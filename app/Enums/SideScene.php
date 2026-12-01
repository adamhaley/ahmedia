<?php

declare(strict_types=1);

namespace App\Enums;

use App\Enums\Concerns\TranslatesLabels;
use Filament\Support\Contracts\HasLabel;

/**
 * A scroll-driven animation in a service page's right column (components/side-scene), each drawn by
 * public/{value}-scene.js.
 */
enum SideScene: string implements HasLabel
{
    use TranslatesLabels;

    case SecondBrain = 'second-brain';

    /** What the scene shows, for screen readers. */
    public function altText(): string
    {
        return match ($this) {
            self::SecondBrain => 'An illuminated brain projecting beams onto a screen of linked notes, which light up cluster by cluster as you read: a second brain\'s knowledge graph.',
        };
    }
}
