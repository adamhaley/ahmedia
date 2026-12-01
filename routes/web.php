<?php

use App\Http\Controllers\Auth\GoogleAuthController;
use App\Http\Controllers\CaseStudyController;
use App\Http\Controllers\Chat\AskChatQuestionController;
use App\Http\Controllers\Chat\StoreChatLeadController;
use App\Http\Controllers\PostController;
use App\Http\Controllers\StoreContactSubmissionController;
use Illuminate\Support\Facades\Route;

Route::get('/auth/google', [GoogleAuthController::class, 'redirect'])->name('auth.google.redirect');
Route::get('/auth/google/callback', [GoogleAuthController::class, 'callback'])->name('auth.google.callback');

// Lets Adam browse the real site while the coming-soon gate is on for
// everyone else -- 404s on a wrong/missing token rather than 403, so it
// doesn't even hint the route exists. See config/coming-soon.php.
Route::get('/preview/{token}', function (string $token) {
    abort_unless(
        config('coming-soon.bypass_token') && hash_equals((string) config('coming-soon.bypass_token'), $token),
        404
    );

    return redirect('/')->withCookie(cookie('coming_soon_bypass', 'granted', 60 * 24 * 365));
})->name('coming-soon.preview');

// Living style guide (resources/styleguide): local development only, never routed in production
if (app()->isLocal()) {
    Route::get('/styleguide', fn () => response()->file(resource_path('styleguide/index.html')))->name('styleguide');
    Route::get('/styleguide/assets/{file}', fn (string $file) => response()->file(resource_path('styleguide/assets/'.$file)))
        ->where('file', '[A-Za-z0-9-]+\.(png|webp|jpg|svg)')
        ->name('styleguide.asset');
}

Route::get('/case-studies/{slug}', CaseStudyController::class)->name('case-studies.show');
Route::get('/blog/{slug}', PostController::class)->name('posts.show');

Route::post('/chat/ask', AskChatQuestionController::class)
    ->middleware('throttle:20,1')
    ->name('chat.ask');

Route::post('/chat/lead', StoreChatLeadController::class)
    ->middleware('throttle:5,1')
    ->name('chat.lead');

Route::post('/contact', StoreContactSubmissionController::class)
    ->middleware('throttle:5,1')
    ->name('contact.store');

// Service pages renamed in the 2026-11 restructure
Route::permanentRedirect('/services/ai-consulting', '/services/consultations');
Route::permanentRedirect('/services/custom-programming', '/services/automations');
Route::permanentRedirect('/services/website-design', '/services/web-design-and-branding');

// Prism CMS core registers `/` (page.home) and the catch-all page route (page.show).
