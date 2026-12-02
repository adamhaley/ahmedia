<?php

namespace App\Filament\Resources\Pages;

use App\Enums\ButtonStyle;
use App\Enums\PageTemplate;
use App\Enums\SideScene;
use App\Filament\Resources\Pages\Pages\CreatePage;
use App\Filament\Resources\Pages\Pages\EditPage;
use App\Filament\Resources\Pages\Pages\ListPages;
use App\Filament\Resources\Pages\RelationManagers\ChildPagesRelationManager;
use App\Filament\Resources\Pages\RelationManagers\PackagesRelationManager;
use App\Models\DopplerRingStyle;
use App\Models\Page;
use App\Models\Testimonial;
use BackedEnum;
use Filament\Actions\Action;
use Filament\Actions\DeleteAction;
use Filament\Actions\EditAction;
use Filament\Forms\Components\FileUpload;
use Filament\Forms\Components\Hidden;
use Filament\Forms\Components\MarkdownEditor;
use Filament\Forms\Components\Repeater;
use Filament\Forms\Components\Select;
use Filament\Forms\Components\Textarea;
use Filament\Forms\Components\TextInput;
use Filament\Forms\Components\Toggle;
use Filament\Resources\Resource;
use Filament\Schemas\Components\Grid;
use Filament\Schemas\Components\Section;
use Filament\Schemas\Components\Utilities\Get;
use Filament\Schemas\Components\Utilities\Set;
use Filament\Schemas\Schema;
use Filament\Support\Icons\Heroicon;
use Filament\Tables\Columns\IconColumn;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Filters\TernaryFilter;
use Filament\Tables\Table;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Unique;
use UnitEnum;

class PageResource extends Resource
{
    /** The rings picker's "No rings" option, set apart from the empty "inherit" choice. */
    private const NoRings = 'none';

    protected static ?string $model = Page::class;

    protected static string|UnitEnum|null $navigationGroup = 'Site';

    protected static string|BackedEnum|null $navigationIcon = Heroicon::OutlinedDocumentText;

    protected static ?string $recordTitleAttribute = 'title';

    protected static ?int $navigationSort = 10;

    public static function form(Schema $schema): Schema
    {
        return $schema->columns(1)->components([
            Section::make('Page')->columns(2)->schema([
                TextInput::make('title')
                    ->required()
                    ->live(onBlur: true)
                    ->afterStateUpdated(function (Set $set, ?string $state, string $operation): void {
                        if ($operation === 'create') {
                            $set('slug', Str::slug((string) $state));
                        }
                    }),
                TextInput::make('slug')
                    ->required()
                    ->alphaDash()
                    ->prefix(fn (Get $get): string => Page::query()->find($get('parent_id'))?->url() ?? '/')
                    ->unique(ignoreRecord: true, modifyRuleUsing: fn (Unique $rule, Get $get): Unique => $rule->where('parent_id', $get('parent_id')))
                    ->hidden(fn (Get $get): bool => self::template($get) === PageTemplate::Home),
                Select::make('parent_id')
                    ->label('Parent page')
                    ->options(fn (?Page $record): array => Page::query()
                        ->whereNotIn('id', $record ? [$record->id, ...$record->descendantIds()] : [])
                        ->where('template', '!=', PageTemplate::Home)
                        ->orderBy('path')
                        ->pluck('title', 'id')
                        ->all())
                    ->placeholder('None (top level)')
                    ->live()
                    ->hidden(fn (Get $get): bool => self::template($get) === PageTemplate::Home),
                Select::make('template')
                    ->options(fn (?Page $record): array => self::templateOptions($record))
                    ->default(PageTemplate::Standard)
                    ->required()
                    ->live(),
                Toggle::make('is_published')
                    ->label('Published')
                    ->default(true)
                    ->helperText('Unpublished pages are only visible while logged in to the admin.'),
                Toggle::make('show_in_nav')
                    ->label('Show in main navigation')
                    ->helperText('Top-level pages only; child pages appear in their parent\'s dropdown.'),
                TextInput::make('nav_anchor')
                    ->label('Homepage navigation anchor')
                    ->helperText('When set, this page\'s nav link jumps to that homepage section (e.g. approach) instead of opening the page. Leave empty to link to the page itself.'),
            ]),

            Section::make('Hero')
                ->description(fn (Get $get): ?string => self::template($get) === PageTemplate::Logo
                    ? 'The heading above the rings lab. Its eyebrow is the one under Content.'
                    : null)
                ->schema([
                    TextInput::make('hero_heading')->label('Heading')->placeholder('Defaults to the page title'),
                    TextInput::make('hero_subheading')->label('Subheading'),
                    Repeater::make('hero_points')
                        ->label('Points under the button')
                        ->helperText('Short proof points, shown in a line under the hero button. Links work as [text](url), e.g. [(765) 307-5537](tel:+17653075537).')
                        ->simple(TextInput::make('point')->required())
                        ->reorderable()
                        ->defaultItems(0)
                        ->visible(fn (Get $get): bool => self::template($get) === PageTemplate::Home),
                    // Empty means "inherit" on a child page, so "No rings" is its own option there,
                    // stored as hide_doppler_rings
                    Select::make('doppler_ring_style_id')
                        ->label('Doppler rings')
                        // + rather than spread: spreading renumbers the style ids
                        ->options(fn (Get $get): array => DopplerRingStyle::query()->orderBy('name')->pluck('name', 'id')->all()
                            + ($get('parent_id') ? [self::NoRings => 'No rings'] : []))
                        ->placeholder(fn (Get $get): string => $get('parent_id') ? 'Same as parent page' : 'No rings')
                        ->formatStateUsing(fn (mixed $state, ?Page $record): mixed => $record?->hide_doppler_rings ? self::NoRings : $state)
                        ->dehydrateStateUsing(fn (mixed $state): mixed => $state === self::NoRings ? null : $state)
                        ->live()
                        ->helperText(fn (Get $get): string => self::ringsHelperText($get))
                        ->hidden(fn (Get $get): bool => self::template($get) === PageTemplate::Logo),
                    Hidden::make('hide_doppler_rings')
                        ->dehydrateStateUsing(fn (Get $get): bool => $get('doppler_ring_style_id') === self::NoRings),
                    FileUpload::make('hero_image')
                        ->label('Side image')
                        ->helperText('Shown beside the body text on service pages (below the heading on narrow screens). Leave empty for no image.')
                        ->image()
                        ->imageEditor()
                        ->disk('public')
                        ->directory('pages')
                        ->visibility('public')
                        ->hidden(fn (Get $get): bool => in_array(self::template($get), [PageTemplate::Home, PageTemplate::Logo], true)),
                    Select::make('side_scene')
                        ->label('Side scene')
                        ->options(SideScene::class)
                        ->placeholder('None')
                        ->helperText('A scroll-driven animation in the right column beside the body, in place of the side image. It stays in view and plays as visitors read.')
                        ->visible(fn (Get $get): bool => self::template($get) === PageTemplate::Service),
                ]),

            Section::make('Content')
                ->description(fn (Get $get): ?string => match (self::template($get)) {
                    PageTemplate::Home => 'The spotlight section on the homepage, with its buttons.',
                    PageTemplate::Contact => 'The eyebrow is also used above the contact form on the homepage.',
                    PageTemplate::CaseStudiesIndex => 'The eyebrow is also used above the case studies on the homepage.',
                    PageTemplate::Service => 'To put a section inside the body, give its token a line of its own: [[credentials]], [[projects]], [[projects:workflow]], [[projects:website]] or [[packages]]. Sections you don\'t place keep their default spot after the body.',
                    PageTemplate::Logo => 'The eyebrow sits above the lab; the heading, body and bullets tell the story below it. Leave a blank line between paragraphs. Buttons aren\'t shown on this page.',
                    default => null,
                })
                ->schema([
                    TextInput::make('section_eyebrow')->label('Eyebrow'),
                    TextInput::make('section_heading')->label('Heading'),
                    MarkdownEditor::make('body')
                        ->helperText('Markdown: ## headings, **bold**, lists, links, tables and images.')
                        ->fileAttachmentsDisk('public')
                        ->fileAttachmentsDirectory('pages')
                        ->hidden(fn (Get $get): bool => self::template($get) === PageTemplate::Logo),
                    // The lab splits its story on blank lines itself (pages/logo)
                    Textarea::make('body')
                        ->rows(5)
                        ->visible(fn (Get $get): bool => self::template($get) === PageTemplate::Logo),
                    Grid::make(1)
                        ->visible(fn (Get $get): bool => in_array(self::template($get), [PageTemplate::Home, PageTemplate::About, PageTemplate::Standard, PageTemplate::Service, PageTemplate::Logo], true))
                        ->schema([
                            Repeater::make('bullets')
                                ->simple(TextInput::make('bullet')->required())
                                ->reorderable()
                                ->defaultItems(0),
                            Repeater::make('approach_steps')
                                ->label('Approach steps')
                                ->helperText('The numbered steps in the rings diagram beside this section; each adds a ring. Up to 4. Leave empty for: '.implode(', ', Page::DefaultApproachSteps).'.')
                                ->simple(TextInput::make('step')->required())
                                ->reorderable()
                                ->maxItems(4)
                                ->defaultItems(0)
                                ->visible(fn (Get $get): bool => self::template($get) === PageTemplate::Home),
                            Repeater::make('buttons')
                                ->schema([
                                    TextInput::make('label')->required(),
                                    TextInput::make('url')->label('Link')->required()->placeholder('/services/ or /contact/'),
                                    Select::make('style')->options(ButtonStyle::class)->default(ButtonStyle::Secondary->value)->required(),
                                ])
                                ->columns(3)
                                ->reorderable()
                                ->defaultItems(0),
                        ]),
                ]),

            Section::make('Portrait')
                ->description('The round photo beside the story.')
                ->visible(fn (Get $get): bool => self::template($get) === PageTemplate::About)
                ->columns(2)
                ->schema([
                    FileUpload::make('circle_image')
                        ->label('Photo')
                        ->image()
                        ->imageEditor()
                        ->imageEditorAspectRatios(['1:1'])
                        ->disk('public')
                        ->directory('pages')
                        ->visibility('public'),
                    TextInput::make('circle_image_alt')->label('Alt text')->placeholder('e.g. Adam Haley'),
                ]),

            Section::make('Services card')
                ->description('How this service appears in the grid on the homepage and the Services page.')
                ->visible(fn (Get $get): bool => self::template($get) === PageTemplate::Service)
                ->schema([
                    Textarea::make('card_excerpt')->label('Card text')->rows(2),
                    FileUpload::make('card_image')
                        ->label('Card image')
                        ->image()
                        ->imageEditor()
                        ->disk('public')
                        ->directory('pages')
                        ->visibility('public'),
                ]),

            Section::make('Testimonials')
                ->visible(fn (Get $get): bool => self::template($get) === PageTemplate::Home)
                ->schema([
                    Select::make('cta_testimonial_id')
                        ->label('Featured quote')
                        ->relationship('ctaTestimonial', 'name')
                        ->getOptionLabelFromRecordUsing(fn (Testimonial $testimonial): string => "{$testimonial->name} ({$testimonial->project})")
                        ->placeholder('First in the Testimonials order')
                        ->helperText('Shown as the large card in "What clients say", above the contact form. Without one, or if it is turned off, the first testimonial in order is used.'),
                ]),

            Section::make('Call to action')
                ->description('The banner at the bottom of the page. Leave the heading empty to hide it.')
                ->hidden(fn (Get $get): bool => in_array(self::template($get), [PageTemplate::Home, PageTemplate::Contact], true))
                ->columns(3)
                ->schema([
                    TextInput::make('cta_eyebrow')->label('Eyebrow'),
                    TextInput::make('cta_heading')->label('Heading'),
                    TextInput::make('cta_button_label')->label('Button label')->placeholder('Start a Project'),
                    Textarea::make('cta_copy')
                        ->label('Supporting line')
                        ->placeholder(Page::DefaultCtaCopy)
                        ->rows(2)
                        ->columnSpanFull(),
                    Select::make('cta_testimonial_id')
                        ->label('Quote beside the button')
                        ->relationship('ctaTestimonial', 'name')
                        ->getOptionLabelFromRecordUsing(fn (Testimonial $testimonial): string => "{$testimonial->name} ({$testimonial->project})")
                        ->placeholder('No quote')
                        ->helperText('A client quote shown next to the call to action. Hidden if the testimonial is turned off.')
                        ->columnSpanFull(),
                ]),

            Section::make('Side card')
                ->description('A small card in the right column beside the page body, which stays in view as visitors scroll. Leave the title empty to hide it.')
                ->visible(fn (Get $get): bool => self::template($get) === PageTemplate::Service)
                ->columns(2)
                ->schema([
                    TextInput::make('side_card.title')->label('Title')->placeholder('Hear it for yourself'),
                    TextInput::make('side_card.note')->label('Note'),
                    TextInput::make('side_card.link_label')->label('Link text')->placeholder('(765) 307-5537'),
                    TextInput::make('side_card.link_url')->label('Link')->placeholder('tel:+17653075537'),
                ]),

            Section::make('Search engines')->collapsed()->schema([
                TextInput::make('meta_title')->placeholder('Defaults to "Page title | AH Media.ai"'),
                Textarea::make('meta_description')->rows(2)->maxLength(500),
                FileUpload::make('og_image')
                    ->label('Social sharing image')
                    ->image()
                    ->imageEditor()
                    ->imageEditorAspectRatios(['1200:630'])
                    ->disk('public')
                    ->directory('pages')
                    ->visibility('public'),
            ]),
        ]);
    }

    public static function table(Table $table): Table
    {
        return $table
            ->reorderable('sort_order')
            ->defaultSort('sort_order')
            ->columns([
                TextColumn::make('title')
                    ->description(fn (Page $record): string => $record->url())
                    ->searchable(),
                TextColumn::make('template')->badge(),
                IconColumn::make('is_published')
                    ->label('Published')
                    ->boolean()
                    ->falseIcon(Heroicon::OutlinedMinusCircle)
                    ->falseColor('gray'),
                IconColumn::make('show_in_nav')
                    ->label('In nav')
                    ->boolean()
                    ->falseIcon(Heroicon::OutlinedMinusCircle)
                    ->falseColor('gray'),
                TextColumn::make('updated_at')->since()->sortable(),
            ])
            ->filters([
                SelectFilter::make('template')->options(PageTemplate::class),
                TernaryFilter::make('is_published')->label('Published'),
            ])
            ->recordActions([
                Action::make('viewLive')
                    ->label('View')
                    ->icon(Heroicon::OutlinedArrowTopRightOnSquare)
                    ->color('gray')
                    ->url(fn (Page $record): string => $record->url(), shouldOpenInNewTab: true),
                EditAction::make(),
                DeleteAction::make(),
            ])
            ->recordAction('edit');
    }

    /**
     * @param  Page  $record
     * @return array<string, string>
     */
    public static function getGlobalSearchResultDetails(Model $record): array
    {
        return ['URL' => $record->url()];
    }

    public static function getRelations(): array
    {
        return [
            ChildPagesRelationManager::class,
            PackagesRelationManager::class,
        ];
    }

    public static function getPages(): array
    {
        return [
            'index' => ListPages::route('/'),
            'create' => CreatePage::route('/create'),
            'edit' => EditPage::route('/{record}/edit'),
        ];
    }

    private static function ringsHelperText(Get $get): string
    {
        $parent = Page::query()->find($get('parent_id'));
        if (! $parent || filled($get('doppler_ring_style_id'))) {
            return 'Rings behind the hero title. Styles are edited under Site → Doppler rings.';
        }

        $inherited = $parent->heroRingStyle()?->name;

        return $inherited
            ? "Inheriting \"{$inherited}\" from {$parent->title}. Pick a style to override it."
            : "{$parent->title} has no rings, so neither does this page. Pick a style to add them.";
    }

    private static function template(Get $get): ?PageTemplate
    {
        $template = $get('template');

        return $template instanceof PageTemplate ? $template : PageTemplate::tryFrom((string) $template);
    }

    /** @return array<string, string> */
    private static function templateOptions(?Page $record): array
    {
        $usedSystemTemplates = Page::query()
            ->when($record, fn ($query) => $query->whereKeyNot($record->id))
            ->pluck('template')
            ->filter(fn (PageTemplate $template): bool => $template->isSystem());

        return collect(PageTemplate::cases())
            ->filter(fn (PageTemplate $template): bool => $template === $record?->template
                || ! $template->isSystem()
                || ! $usedSystemTemplates->contains($template))
            ->mapWithKeys(fn (PageTemplate $template): array => [$template->value => $template->getLabel()])
            ->all();
    }
}
