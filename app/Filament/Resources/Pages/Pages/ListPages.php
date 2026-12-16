<?php

namespace App\Filament\Resources\Pages\Pages;

use App\Filament\Resources\Pages\PageResource;
use Filament\Actions\CreateAction;
use Filament\Resources\Pages\ListRecords;
use Filament\Schemas\Components\Tabs\Tab;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Builder;

class ListPages extends ListRecords
{
    protected static string $resource = PageResource::class;

    protected function getHeaderActions(): array
    {
        return [
            CreateAction::make(),
        ];
    }

    /** @return array<string, Tab> */
    public function getTabs(): array
    {
        return [
            'top' => Tab::make('Top level')
                ->modifyQueryUsing(fn (Builder $query): Builder => $query->whereNull('parent_id')),
            'all' => Tab::make('All pages'),
        ];
    }

    /**
     * Only the top-level tab is drag-reorderable. Child pages are reordered in their parent's
     * "Child pages" tab: one flat list of every level would let a single drag reshuffle sort_order
     * across unrelated parents, while the nav and children() order each level on its own. The flat
     * list sorts by path instead, so a section's pages sit together under their parent.
     *
     * Closures, because the table is built before a tab switch updates activeTab.
     */
    public function table(Table $table): Table
    {
        return $table
            ->reorderable('sort_order', fn (): bool => $this->activeTab !== 'all')
            ->defaultSort(fn (): string => $this->activeTab === 'all' ? 'path' : 'sort_order');
    }
}
