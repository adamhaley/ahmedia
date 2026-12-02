@php($disk = \Illuminate\Support\Facades\Storage::disk('public'))
<x-layouts.site :title="$caseStudy->title" :description="$caseStudy->summary">
  <x-hero
    eyebrow="Case Study"
    :title="$caseStudy->title"
    :copy="$caseStudy->summary"
  />

  {{-- The client's own words, right after the summary --}}
  @if ($caseStudy->testimonial?->is_active)
  <section class="section case-study-quote-section">
    <div class="container">
      <blockquote class="surface-card case-study-quote">
        <p>“{{ $caseStudy->testimonial->body }}”</p>
        <footer>{{ $caseStudy->testimonial->name }}@if ($caseStudy->testimonial->affiliation), {{ $caseStudy->testimonial->affiliation }}@endif</footer>
      </blockquote>
    </div>
  </section>
  @endif

  <section class="section">
    <div class="container case-study-layout">
      <aside class="case-study-facts">
        @if ($caseStudy->client_name)
        <p class="eyebrow">Client</p>
        <p class="case-study-fact">{{ $caseStudy->client_name }}</p>
        @endif
        @if ($caseStudy->builtPeriod())
        <p class="eyebrow">Built</p>
        <p class="case-study-fact">{{ $caseStudy->builtPeriod() }}</p>
        @endif
        @if (count($caseStudy->tags ?? []))
        <p class="eyebrow">Focus</p>
        <ul class="case-study-tags">
          @foreach ($caseStudy->tags as $tag)
          <li>{{ $tag }}</li>
          @endforeach
        </ul>
        @endif
        @if ($caseStudy->external_link)
        <a class="preview-link" href="{{ $caseStudy->external_link }}" rel="noopener" target="_blank">Visit the site</a>
        @endif
        @if ($caseStudy->hero_image)
        {{-- The whole page at a glance; the box shows what the browser frame shows, and a click
             scrolls the frame there (scripts.js) --}}
        <div class="page-minimap" data-page-minimap aria-hidden="true">
          <img src="{{ $disk->url($caseStudy->hero_image) }}" alt="" />
          <span class="page-minimap-window"></span>
        </div>
        @endif
      </aside>
      <div class="case-study-body">
        @if ($caseStudy->hero_image)
        {{-- The site's full page in a browser window, scrolled inside the frame --}}
        <figure class="browser-frame">
          <div class="browser-frame-bar" aria-hidden="true"><span></span><span></span><span></span></div>
          <div class="browser-frame-view" data-browser-frame tabindex="0" role="region" aria-label="{{ $caseStudy->title }}, full page; scroll to see more">
            <img src="{{ $disk->url($caseStudy->hero_image) }}" alt="{{ $caseStudy->title }}" />
          </div>
        </figure>
        @endif
        @if ($caseStudy->narrative)
        <x-markdown class="case-study-prose" :text="$caseStudy->narrative" />
        @endif
      </div>
    </div>
  </section>

  @if ($caseStudy->images->isNotEmpty())
  <section class="section">
    <div class="container">
      <p class="eyebrow">The work</p>
      <div class="case-study-gallery">
        @foreach ($caseStudy->images as $image)
        <figure class="case-study-figure">
          <a href="{{ $disk->url($image->image) }}" target="_blank"><img src="{{ $disk->url($image->image) }}" alt="{{ $image->alt_text }}" loading="lazy" /></a>
          @if ($image->alt_text)
          <figcaption>{{ $image->alt_text }}</figcaption>
          @endif
        </figure>
        @endforeach
      </div>
    </div>
  </section>
  @endif

  @if ($caseStudy->package?->is_published && $caseStudy->package->page?->is_published)
  <x-cta-band
    eyebrow="Want this for your site?"
    :heading="$caseStudy->package->title"
    :copy="$caseStudy->package->summary"
    buttonLabel="See the package"
    :buttonHref="$caseStudy->package->url()"
  />
  @else
  <x-cta-band
    eyebrow="Start a project"
    heading="Have something like this in mind?"
  />
  @endif
</x-layouts.site>
