(function () {
  const root = document.querySelector('.chat-widget');
  if (!root) return;

  const input = root.querySelector('.chat-input');
  const sendButton = root.querySelector('.chat-send-button');
  const messages = root.querySelector('.chat-messages');
  const closeButton = root.querySelector('.chat-close-button');
  const reopenButton = root.querySelector('.chat-reopen-button');
  const csrfToken = document.querySelector('meta[name="csrf-token"]');

  const faqs = JSON.parse(root.querySelector('.chat-faq-data').textContent);
  const starterFaqs = selectStarterFaqs();
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let hasOpenedBefore = false;
  let isBusy = false;
  let requestPending = false;
  let pendingReplies = 0;
  let replyQueue = Promise.resolve();

  // Two starter chips pinned by likely intent: what AH Media does (FAQ 1) and website
  // pricing (FAQ 5). If either is deleted in the CMS, the first FAQs fill in.
  function selectStarterFaqs() {
    const pinned = [1, 5].map(function (id) {
      return faqs.find(function (faq) { return faq.id === id; });
    }).filter(Boolean);
    return pinned.concat(faqs.filter(function (faq) { return !pinned.includes(faq); })).slice(0, 2);
  }

  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  // Reveals one word per tick at a fixed interval, rather than growing a
  // time/duration ratio that can jump several words at once on a tick --
  // that variable-size jump is what read as jittery. Longer replies get a
  // shorter per-word delay so they don't drag on forever.
  function revealWords(element) {
    if (reduceMotion.matches) return Promise.resolve();

    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const words = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      (node.nodeValue.match(/\S+\s*|\s+/g) || []).forEach(function (word) {
        words.push({ node: node, text: word });
      });
      node.nodeValue = '';
    }
    if (!words.length) return Promise.resolve();

    element.setAttribute('aria-busy', 'true');
    const wordDelay = Math.max(18, Math.min(55, 3500 / words.length));
    let revealed = 0;
    return new Promise(function (resolve) {
      const timer = setInterval(function () {
        const word = words[revealed++];
        word.node.nodeValue += word.text;
        messages.scrollTop = messages.scrollHeight;
        if (revealed === words.length) {
          clearInterval(timer);
          element.removeAttribute('aria-busy');
          resolve();
        }
      }, wordDelay);
    });
  }

  // Multi-paragraph answers reveal one block at a time (full paragraph typed
  // out, brief pause, next paragraph starts) instead of typing continuously
  // straight through paragraph breaks.
  function revealMessage(element) {
    const blocks = Array.from(element.children).filter(function (child) {
      return child.textContent.trim().length > 0;
    });
    if (blocks.length <= 1) return revealWords(element);

    blocks.forEach(function (block) { block.style.display = 'none'; });

    return blocks.reduce(function (promise, block, index) {
      return promise.then(function () {
        block.style.display = '';
        return revealWords(block);
      }).then(function () {
        if (index < blocks.length - 1) return delay(220);
      });
    }, Promise.resolve());
  }

  function addMessage(content, isUser, isHtml) {
    const messageDiv = document.createElement('div');
    messageDiv.className = 'chat-message ' + (isUser ? 'chat-user-message' : 'chat-bot-message chat-answer');

    if (isHtml) {
      // FAQ answers are trusted, admin-authored RichEditor HTML -- the same
      // trust level the FAQ page itself renders with {!! $item->answer !!}.
      messageDiv.innerHTML = content;
    } else {
      messageDiv.textContent = content;
    }

    if (isUser) {
      messages.appendChild(messageDiv);
      messages.scrollTop = messages.scrollHeight;
      return Promise.resolve();
    }

    pendingReplies++;
    syncBusy();
    replyQueue = replyQueue.then(function () {
      messages.appendChild(messageDiv);
      messages.scrollTop = messages.scrollHeight;
      return revealMessage(messageDiv);
    }).finally(function () {
      pendingReplies--;
      syncBusy();
    });
    return replyQueue;
  }

  function addTypingIndicator() {
    const indicator = document.createElement('div');
    indicator.className = 'chat-message chat-bot-message chat-typing';
    indicator.innerHTML = '<span></span><span></span><span></span>';
    messages.appendChild(indicator);
    messages.scrollTop = messages.scrollHeight;

    return indicator;
  }

  function setBusy(busy) {
    requestPending = busy;
    syncBusy();
  }

  function syncBusy() {
    isBusy = requestPending || pendingReplies > 0;
    input.disabled = isBusy;
    sendButton.disabled = isBusy;
    root.querySelectorAll('.chat-chip, .chat-option').forEach(function (button) {
      button.disabled = isBusy;
    });
  }

  // Chip/option answers already have the content on hand (no network round
  // trip), but still pause on a "thinking" indicator first so they don't
  // feel out of step with the answers that do go through /chat/ask.
  function respondAfterThinking(question, answer) {
    setBusy(true);
    const typingIndicator = addTypingIndicator();
    return delay(500).then(function () {
      typingIndicator.remove();
      return addMessage(answer, false, true);
    }).then(function () {
      renderConversionCta(question, answer);
    }).finally(function () {
      setBusy(false);
    });
  }

  function renderChips() {
    if (!starterFaqs.length) return;
    const chipsRow = document.createElement('div');
    chipsRow.className = 'chat-chips';

    starterFaqs.forEach(function (faq) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chat-chip';
      chip.textContent = faq.question;
      chip.addEventListener('click', function () {
        if (isBusy) return;
        chipsRow.remove();
        addMessage(faq.question, true);
        respondAfterThinking(faq.question, faq.answer);
      });
      chipsRow.appendChild(chip);
    });

    messages.appendChild(chipsRow);
    messages.scrollTop = messages.scrollHeight;
  }

  function renderOptions(optionsBlock, matches) {
    matches.forEach(function (match) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chat-option';
      button.textContent = match.question;
      button.addEventListener('click', function () {
        if (isBusy) return;
        addMessage(match.question, true);
        optionsBlock.remove();
        respondAfterThinking(match.question, match.answer);
      });
      optionsBlock.appendChild(button);
    });
  }

  // The widget is designed for a single-turn Q&A, not an open-ended
  // conversation -- every answered FAQ (chip, option, or confident match)
  // ends with a direct path onward, rather than leaving the visitor to find
  // the FAQ page or contact form on their own.
  function renderConversionCta(question, answer) {
    const cta = document.createElement('div');
    cta.className = 'chat-options chat-cta-row';

    // Offer the page the answer names, or else a related question.
    const namedPage = new DOMParser().parseFromString(answer, 'text/html').querySelector('a[href^="/services/"]');
    const related = faqs.find(function (faq) { return [15, 5, 1].includes(faq.id) && faq.answer !== answer; });
    if (namedPage) {
      const pageLink = document.createElement('a');
      pageLink.href = namedPage.getAttribute('href');
      pageLink.className = 'chat-option';
      pageLink.textContent = namedPage.textContent;
      cta.appendChild(pageLink);
    } else if (related) {
      const relatedButton = document.createElement('button');
      relatedButton.type = 'button';
      relatedButton.className = 'chat-option';
      relatedButton.textContent = related.question;
      relatedButton.addEventListener('click', function () {
        if (isBusy) return;
        cta.remove();
        addMessage(related.question, true);
        respondAfterThinking(related.question, related.answer);
      });
      cta.appendChild(relatedButton);
    }

    const projectLink = document.createElement('a');
    projectLink.href = '/#contact';
    projectLink.className = 'chat-option chat-cta-option';
    projectLink.textContent = 'Start a Project';
    cta.appendChild(projectLink);

    messages.appendChild(cta);
    messages.scrollTop = messages.scrollHeight;
  }

  function postJson(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-TOKEN': csrfToken.getAttribute('content'),
      },
      body: JSON.stringify(body),
    });
  }

  function renderLeadForm(question) {
    const form = document.createElement('form');
    form.className = 'chat-lead-form';
    form.innerHTML =
      '<label for="chat-lead-name">Name</label>' +
      '<input type="text" class="chat-lead-field" id="chat-lead-name" name="name" placeholder="Your name" required />' +
      '<label for="chat-lead-email">Email</label>' +
      '<input type="email" class="chat-lead-field" id="chat-lead-email" name="email" placeholder="Your email" required />' +
      // Hidden from real visitors via CSS (see .chat-lead-form input[name="website"]
      // in styles.css) -- a bot filling every field it sees will fill this
      // one too, which is exactly what marks it as a bot server-side.
      '<input type="text" class="chat-lead-honeypot" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" />' +
      '<button type="submit" class="chat-lead-submit">Send to Adam</button>' +
      '<p class="form-next-step">We reply within 24 hours. Then we talk through the bottleneck, and we propose an approach and a price before any work begins.</p>' +
      '<p class="chat-field-error" hidden></p>';

    const errorEl = form.querySelector('.chat-field-error');
    const submitButton = form.querySelector('.chat-lead-submit');

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      errorEl.hidden = true;
      submitButton.disabled = true;

      postJson('/chat/lead', {
        name: form.name.value,
        email: form.email.value,
        question: question,
        website: form.website.value,
      })
        .then(function (response) {
          return response.json().then(function (data) {
            return { ok: response.ok, data: data };
          });
        })
        .then(function (result) {
          if (!result.ok) {
            const firstError = result.data.errors && Object.values(result.data.errors)[0];
            errorEl.textContent = (firstError && firstError[0]) || 'Something went wrong. Please try again, or email adam@ahmedia.ai.';
            errorEl.hidden = false;
            submitButton.disabled = false;
            return;
          }

          form.remove();
          addMessage(result.data.message, false);
        })
        .catch(function () {
          errorEl.textContent = 'Something went wrong. Please try again, or email adam@ahmedia.ai.';
          errorEl.hidden = false;
          submitButton.disabled = false;
        });
    });

    messages.appendChild(form);
    messages.scrollTop = messages.scrollHeight;
  }

  function renderFallback(question) {
    return addMessage("We can answer questions about services, website pricing and how projects work. Ask about one of those, or send your question straight to Adam.", false)
      .then(function () {
        const options = document.createElement('div');
        options.className = 'chat-options';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'chat-option';
        button.textContent = 'Send my question to Adam';
        button.addEventListener('click', function () {
          if (isBusy) return;
          options.remove();
          renderLeadForm(question);
        });
        options.appendChild(button);
        messages.appendChild(options);
        messages.scrollTop = messages.scrollHeight;
      });
  }

  function handleResponse(question, data) {
    if (data.outcome === 'greeting' || data.outcome === 'farewell') {
      return addMessage(data.reply, false);
    }

    if (data.outcome === 'confident' && data.matches.length > 0) {
      return addMessage(data.matches[0].answer, false, true).then(function () {
        renderConversionCta(question, data.matches[0].answer);
      });
    }

    if (data.outcome === 'ambiguous' && data.matches.length > 0) {
      const optionsBlock = document.createElement('div');
      optionsBlock.className = 'chat-options';
      return addMessage("Here's what we can help with:", false).then(function () {
        messages.appendChild(optionsBlock);
        renderOptions(optionsBlock, data.matches);
        messages.scrollTop = messages.scrollHeight;
      });
    }

    return renderFallback(question);
  }

  function askQuestion(question) {
    if (!question.trim() || isBusy || !csrfToken) return;

    root.querySelectorAll('.chat-chips, .chat-options').forEach(function (element) { element.remove(); });
    addMessage(question, true);
    setBusy(true);

    const typingIndicator = addTypingIndicator();

    // The FAQ match itself resolves near-instantly -- pairing it with a
    // fixed minimum delay keeps the "thinking" indicator from just flashing
    // by, which read as too abrupt.
    Promise.all([
      postJson('/chat/ask', { question: question }).then(function (response) {
        if (!response.ok) throw new Error('chat request failed');
        return response.json();
      }),
      delay(500),
    ])
      .then(function (results) {
        const data = results[0];
        typingIndicator.remove();
        return handleResponse(question, data);
      })
      .catch(function () {
        typingIndicator.remove();
        return addMessage('Something went wrong. Ask again in a moment, or use the <a href="/contact">Contact page</a>.', false, true);
      })
      .finally(function () {
        setBusy(false);
      });
  }

  function sendMessage(message) {
    const question = message.trim();
    if (!question || isBusy) return;

    input.value = '';
    askQuestion(question);
  }

  closeButton.addEventListener('click', function () {
    root.classList.remove('is-open');
  });

  reopenButton.addEventListener('click', function () {
    root.classList.add('is-open');

    if (!hasOpenedBefore) {
      hasOpenedBefore = true;
      addMessage("Hi! This is AH Media's automated assistant, and it answers from the FAQ. Ask about services, how projects work, or website pricing.", false)
        .then(renderChips);
    }
  });

  sendButton.addEventListener('click', function () {
    sendMessage(input.value);
  });

  input.addEventListener('keypress', function (event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendMessage(input.value);
    }
  });
})();

(function () {
  const root = document.querySelector('.back-to-top-link');
  if (!root) return;

  const threshold = 200;
  const link = root.querySelector('a');
  let hideTimer;

  function syncBackToTop() {
    if (window.scrollY > threshold) {
      root.classList.add('in');
      clearTimeout(hideTimer);
      requestAnimationFrame(() => root.classList.add('visible'));
      return;
    }

    root.classList.remove('visible');
    hideTimer = window.setTimeout(() => root.classList.remove('in'), 180);
  }

  link.addEventListener('click', function (event) {
    event.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  window.addEventListener('scroll', syncBackToTop, { passive: true });
  syncBackToTop();
})();
// On subpages with a CTA band, every "Start a Project" link (/#contact) opens
// the contact form inline instead of navigating to the homepage form. Pages
// without the panel (the homepage, which has its own form) are untouched.
(function () {
  const panel = document.getElementById('cta-contact-form');
  if (!panel) return;

  const scrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';

  function openForm() {
    panel.hidden = false;
    document.querySelectorAll('[aria-controls="cta-contact-form"]').forEach(function (trigger) {
      trigger.setAttribute('aria-expanded', 'true');
    });
    const firstField = panel.querySelector('input[name="name"]');
    if (firstField) firstField.focus({ preventScroll: true });
    panel.scrollIntoView({ behavior: scrollBehavior, block: 'start' });
  }

  // Delegated so links added later (the chat widget's "Start a Project") work too.
  document.addEventListener('click', function (event) {
    const link = event.target.closest('a[href="/#contact"]');
    if (!link) return;
    event.preventDefault();
    openForm();
  });

  // After a submission the page reloads with the panel already open; bring
  // the thank-you message or the validation errors into view.
  if (!panel.hidden) panel.scrollIntoView({ block: 'start' });
})();

// Mobile menu: below 760px the primary nav sits behind a hamburger button
// (after monkmagazine.com's). The links are only hidden once this has run
// (html.js-nav), so they stay reachable if the script fails. Runs before the
// header block below so its first height measurement sees the one-row header.
(function () {
  const header = document.querySelector('.site-header');
  const toggle = header && header.querySelector('.nav-toggle');
  const nav = toggle && document.getElementById(toggle.getAttribute('aria-controls'));
  if (!nav) return;

  const mobile = window.matchMedia('(max-width: 760px)');

  function isOpen() {
    return toggle.getAttribute('aria-expanded') === 'true';
  }

  const subtoggles = nav.querySelectorAll('.nav-subtoggle');

  // Child-page lists start open inside the phone menu and closed as
  // dropdowns above 760px, where the caret button opens them (tablets have
  // no hover to do it).
  function resetSubs() {
    subtoggles.forEach(function (button) {
      button.setAttribute('aria-expanded', mobile.matches ? 'true' : 'false');
    });
  }

  // Closing the menu also resets any folded child-page lists.
  function setOpen(open) {
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    header.classList.toggle('is-menu-open', open);
    if (!open) resetSubs();
  }

  resetSubs();

  document.documentElement.classList.add('js-nav');

  toggle.addEventListener('click', function () {
    setOpen(!isOpen());
  });

  function toggleSub(button) {
    const expanded = button.getAttribute('aria-expanded') === 'true';
    button.setAttribute('aria-expanded', expanded ? 'false' : 'true');
  }

  subtoggles.forEach(function (button) {
    button.addEventListener('click', function () {
      toggleSub(button);
    });
  });

  nav.addEventListener('click', function (event) {
    const link = event.target.closest('a');
    if (!link) return;
    // On mobile a parent's own link opens its child pages instead of navigating.
    const sub = mobile.matches && link.parentElement.classList.contains('has-dropdown')
      && link.parentElement.querySelector('.nav-subtoggle');
    if (sub) {
      event.preventDefault();
      toggleSub(sub);
      return;
    }
    // Covers the home page's #anchor links, which don't navigate away.
    setOpen(false);
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (isOpen()) {
      setOpen(false);
      toggle.focus();
      return;
    }
    // Desktop and tablet dropdowns: close the open one and return focus to its button
    const openSub = !mobile.matches && nav.querySelector('.nav-subtoggle[aria-expanded="true"]');
    if (openSub) {
      openSub.setAttribute('aria-expanded', 'false');
      openSub.focus();
    }
  });

  // Above 760px a dropdown closes when a tap, click or focus lands outside it
  function closeSubsOutside(event) {
    if (mobile.matches) return;
    subtoggles.forEach(function (button) {
      if (!button.parentElement.contains(event.target)) button.setAttribute('aria-expanded', 'false');
    });
  }
  document.addEventListener('click', closeSubsOutside);
  document.addEventListener('focusin', closeSubsOutside);

  function closeOnDesktop() {
    setOpen(false);
  }

  if (mobile.addEventListener) {
    mobile.addEventListener('change', closeOnDesktop);
  } else {
    mobile.addListener(closeOnDesktop);
  }
})();

// Header: floats transparent over the hero and turns solid once scrolled.
// Hysteresis (separate enter/exit points) stops momentum scrolling that
// settles near one value from flickering the class. Also publishes the
// header's height, which wraps to two rows on narrow screens, so the hero
// can clear it.
(function () {
  const header = document.querySelector('.site-header');
  if (!header) return;

  // Turns solid alongside the back-to-top button (its threshold is 200)
  const enterThreshold = 60;
  const exitThreshold = 40;
  let isScrolled = false;
  let frameRequested = false;

  function update() {
    frameRequested = false;
    if (!isScrolled && window.scrollY > enterThreshold) {
      isScrolled = true;
    } else if (isScrolled && window.scrollY < exitThreshold) {
      isScrolled = false;
    }
    header.classList.toggle('is-scrolled', isScrolled);
  }

  function requestUpdate() {
    if (frameRequested) return;
    frameRequested = true;
    window.requestAnimationFrame(update);
  }

  function measure() {
    document.documentElement.style.setProperty('--header-height', header.offsetHeight + 'px');
  }

  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', measure);
  measure();
  update();
})();

(function () {
  function initCarousel(root) {
    const track = root.querySelector('[data-carousel-track]');
    const prev = root.querySelector('[data-carousel-prev]');
    const next = root.querySelector('[data-carousel-next]');
    const dots = Array.from(root.querySelectorAll('[data-carousel-dot]'));
    const slides = track ? Array.from(track.children) : [];
    if (!track || slides.length < 2) return;

    let current = 0;

    function show(index) {
      current = index;
      dots.forEach(function (dot, i) {
        if (i === index) {
          dot.setAttribute('aria-current', 'true');
        } else {
          dot.removeAttribute('aria-current');
        }
      });
      if (prev) prev.disabled = index === 0;
      if (next) next.disabled = index === slides.length - 1;
    }

    function goTo(index) {
      const target = Math.max(0, Math.min(slides.length - 1, index));
      track.scrollTo({ left: slides[target].offsetLeft - slides[0].offsetLeft, behavior: 'smooth' });
    }

    let frameRequested = false;
    function sync() {
      frameRequested = false;
      const width = slides[1].offsetLeft - slides[0].offsetLeft || track.clientWidth;
      const index = Math.round(track.scrollLeft / width);
      show(Math.max(0, Math.min(slides.length - 1, index)));
    }

    track.addEventListener('scroll', function () {
      if (frameRequested) return;
      frameRequested = true;
      window.requestAnimationFrame(sync);
    }, { passive: true });

    if (prev) prev.addEventListener('click', function () { goTo(current - 1); });
    if (next) next.addEventListener('click', function () { goTo(current + 1); });
    dots.forEach(function (dot, i) {
      dot.addEventListener('click', function () { goTo(i); });
    });

    track.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goTo(current - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goTo(current + 1);
      }
    });

    show(0);
  }

  // Case study page minimap: its box tracks the part of the page the browser frame shows, and a
  // click centres the frame on that spot
  function initPageMinimap(map) {
    const frame = document.querySelector('[data-browser-frame]');
    if (!frame) {
      return;
    }
    const box = map.querySelector('.page-minimap-window');
    const sync = () => {
      const ratio = map.clientHeight / frame.scrollHeight;
      box.style.top = frame.scrollTop * ratio + 'px';
      box.style.height = frame.clientHeight * ratio + 'px';
    };
    frame.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    map.querySelector('img').addEventListener('load', sync);
    frame.querySelector('img').addEventListener('load', sync);
    map.addEventListener('click', (event) => {
      const ratio = frame.scrollHeight / map.clientHeight;
      const y = (event.clientY - map.getBoundingClientRect().top) * ratio;
      frame.scrollTo({ top: y - frame.clientHeight / 2, behavior: 'smooth' });
    });
    sync();
  }

  function init() {
    document.querySelectorAll('[data-carousel]').forEach(initCarousel);
    document.querySelectorAll('[data-page-minimap]').forEach(initPageMinimap);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

// Phones: tuck both floating controls (chat button and back-to-top arrow)
// away while the reader scrolls down and bring them back on any scroll up,
// or near the end of the page.
// styles.css only acts on .is-scrolling-down below 760px.
(function () {
  let lastY = window.scrollY;
  let frameRequested = false;
  const minDelta = 8;

  function update() {
    frameRequested = false;
    const y = window.scrollY;
    const nearEnd = window.innerHeight + y >= document.documentElement.scrollHeight - 80;
    if (Math.abs(y - lastY) < minDelta && !nearEnd) return;
    document.body.classList.toggle('is-scrolling-down', y > lastY && y > 200 && !nearEnd);
    lastY = y;
  }

  window.addEventListener('scroll', function () {
    if (frameRequested) return;
    frameRequested = true;
    window.requestAnimationFrame(update);
  }, { passive: true });
})();

// Contact forms: inline, styled validation in place of the browser's bubble.
// Errors use the same p.contact-form-error the Blade view renders
// for server errors, tied to the field with aria-describedby. A field is
// checked when it loses focus (once something was typed) and on submit, and
// re-checked as it is corrected.
(function () {
  const messages = {
    name: { valueMissing: 'Please enter your name.' },
    email: {
      valueMissing: 'Please enter your email address.',
      typeMismatch: 'Please enter an email address like name@example.com.',
    },
    message: { valueMissing: 'Please add a message.' },
  };

  function errorFor(field) {
    const set = messages[field.name] || {};
    if (field.validity.valueMissing) return set.valueMissing || 'Please fill in this field.';
    if (field.validity.typeMismatch) return set.typeMismatch || 'Please check this field.';
    if (field.validity.tooLong) return 'Please shorten this a little.';
    return '';
  }

  function show(field, text) {
    const id = field.id + '-error';
    let error = document.getElementById(id);
    const described = (field.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
    if (!text) {
      if (error) error.remove();
      field.removeAttribute('aria-invalid');
      field.setAttribute('aria-describedby', described.filter(function (d) { return d !== id; }).join(' '));
      if (!field.getAttribute('aria-describedby')) field.removeAttribute('aria-describedby');
      return;
    }
    if (!error) {
      error = document.createElement('p');
      error.className = 'contact-form-error';
      error.id = id;
      error.setAttribute('aria-live', 'polite');
      field.closest('.contact-form-row').appendChild(error);
    }
    error.textContent = text;
    field.setAttribute('aria-invalid', 'true');
    if (described.indexOf(id) === -1) described.push(id);
    field.setAttribute('aria-describedby', described.join(' '));
  }

  document.querySelectorAll('form.contact-form').forEach(function (form) {
    const fields = form.querySelectorAll('.contact-form-row:not(.contact-form-honeypot) input, .contact-form-row textarea');

    fields.forEach(function (field) {
      field.addEventListener('blur', function () {
        if (field.value.trim() !== '' || field.hasAttribute('aria-invalid')) show(field, errorFor(field));
      });
      field.addEventListener('input', function () {
        if (field.hasAttribute('aria-invalid')) show(field, errorFor(field));
      });
    });

    form.addEventListener('submit', function (event) {
      let firstInvalid = null;
      fields.forEach(function (field) {
        const text = errorFor(field);
        show(field, text);
        if (text && !firstInvalid) firstInvalid = field;
      });
      if (firstInvalid) {
        event.preventDefault();
        firstInvalid.focus();
      }
    });
  });
})();
