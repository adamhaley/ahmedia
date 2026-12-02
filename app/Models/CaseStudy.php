<?php

namespace App\Models;

use Database\Factories\CaseStudyFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * @property list<string>|null $tags
 */
#[Fillable([
    'title', 'slug', 'summary', 'narrative', 'hero_image', 'external_link', 'tags', 'client_name',
    'started_at', 'completed_at', 'testimonial_id', 'testimonial_quote', 'testimonial_author', 'testimonial_author_role',
    'is_published', 'sort_order', 'source_project_id', 'package_id',
])]
class CaseStudy extends Model
{
    /** @use HasFactory<CaseStudyFactory> */
    use HasFactory;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'tags' => 'array',
            'started_at' => 'date',
            'completed_at' => 'date',
            'is_published' => 'boolean',
        ];
    }

    /** @return BelongsTo<Package, $this> */
    public function package(): BelongsTo
    {
        return $this->belongsTo(Package::class);
    }

    /** @return BelongsTo<Testimonial, $this> */
    public function testimonial(): BelongsTo
    {
        return $this->belongsTo(Testimonial::class);
    }

    /**
     * When the project was built, from its start and finish months: "Feb–Apr 2025", or
     * "Nov 2025 – Jan 2026" across a year end. Null without dates.
     */
    public function builtPeriod(): ?string
    {
        $start = $this->started_at;
        $end = $this->completed_at;
        if (! $start || ! $end) {
            return ($start ?? $end)?->format('M Y');
        }
        if ($start->format('Y-m') === $end->format('Y-m')) {
            return $end->format('M Y');
        }

        return $start->year === $end->year
            ? $start->format('M').'–'.$end->format('M Y')
            : $start->format('M Y').' – '.$end->format('M Y');
    }

    public function url(): string
    {
        return '/case-studies/'.$this->slug;
    }

    /** @return HasMany<CaseStudyImage, $this> */
    public function images(): HasMany
    {
        return $this->hasMany(CaseStudyImage::class)->orderBy('sort_order');
    }
}
