<?php

namespace Tests\Filament\Resources\Pages\Pages;

use App\Enums\PageTemplate;
use App\Filament\Resources\Pages\Pages\ListPages;
use App\Models\AuthorizedEmail;
use App\Models\Page;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Livewire\Livewire;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

#[CoversClass(ListPages::class)]
class ListPagesTest extends TestCase
{
    use RefreshDatabase;

    #[Test]
    public function it_lists_only_top_level_pages_by_default(): void
    {
        [$services, $secondBrain] = $this->serviceWithParent();

        Livewire::actingAs($this->admin())
            ->test(ListPages::class)
            ->assertCanSeeTableRecords([$services])
            ->assertCanNotSeeTableRecords([$secondBrain]);
    }

    #[Test]
    public function it_lists_child_pages_on_the_all_pages_tab(): void
    {
        [$services, $secondBrain] = $this->serviceWithParent();

        Livewire::actingAs($this->admin())
            ->test(ListPages::class)
            ->set('activeTab', 'all')
            ->assertCanSeeTableRecords([$services, $secondBrain], inOrder: true);
    }

    #[Test]
    public function the_all_pages_tab_sorts_by_path_as_soon_as_it_opens(): void
    {
        [$services, $secondBrain] = $this->serviceWithParent();
        $services->update(['sort_order' => 1]);
        $about = Page::query()->create(['title' => 'About', 'slug' => 'about', 'template' => PageTemplate::Standard, 'sort_order' => 2]);

        Livewire::actingAs($this->admin())
            ->test(ListPages::class)
            ->set('activeTab', 'all')
            ->assertCanSeeTableRecords([$about, $services, $secondBrain], inOrder: true);
    }

    /** @return array{Page, Page} */
    private function serviceWithParent(): array
    {
        $services = Page::query()->create(['title' => 'Services', 'slug' => 'services', 'template' => PageTemplate::ServicesIndex]);

        return [$services, Page::query()->create(['title' => 'Second Brain', 'slug' => 'second-brain', 'template' => PageTemplate::Service, 'parent_id' => $services->id])];
    }

    private function admin(): User
    {
        $user = User::factory()->create();
        AuthorizedEmail::query()->create(['email' => $user->email, 'is_active' => true]);

        return $user;
    }
}
