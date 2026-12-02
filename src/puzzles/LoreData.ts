/**
 * LoreData — every user-facing string in the game lives here, as typed `{ kh, en }` pairs.
 * Manuscript texts are verbatim from the design brief (Manuscript #1 completed with one
 * closing clause — flagged for native-speaker review in CLAUDE.md).
 */

export interface LocalizedText {
  readonly kh: string;
  readonly en: string;
}

export type ZoneId = 1 | 2 | 3 | 4;
export type OfferingId = 'incense' | 'candle' | 'lotus';
export type RelicId = 'holyWater' | 'yantra' | 'mirror';
export type ItemId = OfferingId | RelicId;

export const OFFERING_IDS: readonly OfferingId[] = ['incense', 'candle', 'lotus'];
export const RELIC_IDS: readonly RelicId[] = ['holyWater', 'yantra', 'mirror'];
/** Required altar order (Puzzle 2). */
export const RELIC_ORDER: readonly RelicId[] = ['holyWater', 'yantra', 'mirror'];

export interface Manuscript {
  readonly id: number;
  readonly zone: ZoneId;
  readonly title: LocalizedText;
  readonly kh: string;
  readonly en: string;
  readonly position: readonly [number, number, number];
}

export const MANUSCRIPTS: readonly Manuscript[] = [
  {
    id: 1,
    zone: 1,
    title: { kh: 'សាស្ត្រាទី ១ — កំពែងឫស្សី', en: 'Manuscript I — The Bamboo Walls' },
    kh: '«ឆ្នាំ ១៥៩៤ កំពែងឫស្សីក្រុងលង្វែករឹងមាំដូចដែកថែប ទ័ពសត្រូវវាយមិនបែកឡើយ។ ប៉ុន្តែពួកវាបានប្រើល្បិចបាចប្រាក់ដួងចូលក្នុងគុម្ពឫស្សី ទុកជាអន្ទាក់ល្បួងចិត្តលោភលន់របស់អ្នកក្រុងយើង។»',
    en: '"Year 1594. Longvek\'s bamboo walls stood like iron, impenetrable to enemy cannon. Yet they devised a wicked stratagem—firing silver coins into our bamboo thickets, a snare baited for the greed of our own people."',
    position: [-3.2, 0.95, 27.4],
  },
  {
    id: 2,
    zone: 1,
    title: { kh: 'សាស្ត្រាទី ២ — ភាពលោភលន់', en: 'Manuscript II — Greed' },
    kh: '«ភាពលោភលន់បានបាំងភ្នែកអ្នកស្រុក។ ពួកគេនាំគ្នាកាប់បំផ្លាញកំពែងឫស្សីខ្លួនឯងដើម្បីរើសប្រាក់ដួង ដោយមិនដឹងថាគ្រោះមហន្តរាយកំពុងចូលមកដល់។»',
    en: '"Greed blinded the townsfolk. They hacked down their own protective bamboo walls to dig for silver coins, blind to the slaughter approaching from the dark."',
    position: [13.6, 0.62, 35.2],
  },
  {
    id: 3,
    zone: 2,
    title: { kh: 'សាស្ត្រាទី ៣ — យប់បន្ទាយបែក', en: 'Manuscript III — The Night the Fortress Fell' },
    kh: '«នៅយប់បន្ទាយបែក ព្រះសង្ឃ និងអ្នកស្រុកជាច្រើនត្រូវបានសម្លាប់នៅទីប៉ាឆានេះ។ ព្រលឹងដែលស្លាប់ទាំងកំហឹង និងវិប្បដិសារី បានក្លាយជាព្រាយចាំយាមវត្ត។»',
    en: '"On the night the fortress fell, monks and villagers perished in this graveyard. Souls bound by rage and regret twisted into vengeful spirits haunting these stupas."',
    position: [-19.5, 0.62, 9.5],
  },
  {
    id: 4,
    zone: 2,
    title: { kh: 'សាស្ត្រាទី ៤ — តម្រុយចេតិយ', en: 'Manuscript IV — The Crypt Clue' },
    kh: '«តម្រុយបើកចេតិយអាថ៌កំបាំង៖ ចូរបង្វិលសោថ្មទៅកាន់ [ឆ្នាំរោង] នៅពេល [ពេញបូណ៌មី] នាវេលា [កណ្តាលអធ្រាត្រ] ទើបទ្វារបើក។»',
    en: '"Clue to the Secret Crypt: Align the stone dials to [Year of the Naga], under the [Full Moon], at the hour of [Midnight], and the seal shall yield."',
    position: [-26.5, 0.62, -4.6],
  },
  {
    id: 5,
    zone: 2,
    title: { kh: 'សាស្ត្រាទី ៥ — កញ្ចក់បុរាណ', en: 'Manuscript V — The Bronze Mirror' },
    kh: '«កញ្ចក់បុរាណនេះអាចឆ្លុះបញ្ចាំងការពិតនៃវិញ្ញាណ។ វាជាវត្ថុទីបីដែលត្រូវការសម្រាប់ពិធីរំដោះព្រលឹងនៅលើអាសនៈព្រះវិហារ។»',
    en: '"This ancient bronze mirror reflects a spirit\'s true sorrow. It is the third sacred vessel required for the banishment ritual on the Vihara altar."',
    position: [-38.4, 0.82, 2.2],
  },
  {
    id: 6,
    zone: 3,
    title: { kh: 'សាស្ត្រាទី ៦ — ប្រេងចន្លុះ', en: 'Manuscript VI — Torch Oil' },
    kh: '«ប្រេងចន្លុះគឺជាអាយុជីវិតរបស់អ្នក។ បើភ្លើងឆេះ ខ្មោចនឹងឃើញអ្នកពីចម្ងាយ។ បើពន្លត់ភ្លើងហើយពួនក្នុងគុម្ពឫស្សី ឬទូឈើ វានឹងដើរហួសទៅ។»',
    en: '"Torch oil is your lifeline. While lit, the spirit spots you from afar. Extinguish the flame and hide inside bamboo thickets or wooden cabinets so it passes by."',
    position: [21.0, 1.36, 7.6],
  },
  {
    id: 7,
    zone: 3,
    title: { kh: 'សាស្ត្រាទី ៧ — លំដាប់ពិធី', en: 'Manuscript VII — The Order of the Rite' },
    kh: '«លំដាប់នៃពិធីបណ្តេញខ្មោចលើអាសនៈ៖ ដំបូងត្រូវស្រោច [ទឹកមន្ត] ទីពីរក្រាល [គាថាយ័ន្ត] និងចុងក្រោយដាក់ [កញ្ចក់បុរាណ] នៅចំកណ្តាល។»',
    en: '"Order of the Altar Ritual: First pour the [Holy Water], second lay the [Sacred Yantra Cloth], and finally place the [Ancient Bronze Mirror] at the center."',
    position: [37.6, 1.36, 5.6],
  },
  {
    id: 8,
    zone: 3,
    title: { kh: 'សាស្ត្រាទី ៨ — ការក្បត់', en: 'Manuscript VIII — Betrayal' },
    kh: '«វិញ្ញាណនេះមិនមែនកើតពីអំពើអាក្រក់ទេ តែកើតពីការក្បត់ជាតិ។ ប្រសិនបើអ្នកបញ្ចប់ពិធីដោយមានសាស្ត្រាទាំង ៨ នេះ ព្រលឹងនាងនឹងបានទៅកាន់សុគតិភព។»',
    en: '"This spirit was born not of evil, but of betrayal. Complete the ritual while holding all 8 manuscripts, and her soul will finally find peace."',
    position: [17.4, 0.62, -12.2],
  },
];

export const ITEM_NAMES: Readonly<Record<ItemId, LocalizedText>> = {
  incense: { kh: 'ធូបក្រអូប', en: 'Incense Bundle' },
  candle: { kh: 'ទៀនឃ្មុំ', en: 'Beeswax Candle' },
  lotus: { kh: 'ផ្កាឈូកស', en: 'White Lotus' },
  holyWater: { kh: 'ទឹកមន្ត', en: 'Holy Water Bowl' },
  yantra: { kh: 'គាថាយ័ន្ត', en: 'Sacred Yantra Cloth' },
  mirror: { kh: 'កញ្ចក់បុរាណ', en: 'Ancient Bronze Mirror' },
};

export interface ZodiacDial {
  readonly label: LocalizedText;
  readonly options: readonly LocalizedText[];
}

/** Puzzle 1 dials. Solution indices live in ZodiacPuzzle (ZODIAC_SOLUTION = [4, 2, 1]). */
export const ZODIAC_DIALS: readonly ZodiacDial[] = [
  {
    label: { kh: 'ឆ្នាំ', en: 'Year' },
    options: [
      { kh: 'ជូត', en: 'Rat' },
      { kh: 'ឆ្លូវ', en: 'Ox' },
      { kh: 'ខាល', en: 'Tiger' },
      { kh: 'ថោះ', en: 'Rabbit' },
      { kh: 'រោង', en: 'Naga' },
      { kh: 'ម្សាញ់', en: 'Snake' },
    ],
  },
  {
    label: { kh: 'ព្រះចន្ទ', en: 'Moon' },
    options: [
      { kh: 'រនោច', en: 'Waning Moon' },
      { kh: 'ខ្នើត', en: 'Waxing Moon' },
      { kh: 'ពេញបូណ៌មី', en: 'Full Moon' },
      { kh: 'ដាច់ខែ', en: 'New Moon' },
    ],
  },
  {
    label: { kh: 'វេលា', en: 'Hour' },
    options: [
      { kh: 'ព្រលប់', en: 'Dusk' },
      { kh: 'កណ្តាលអធ្រាត្រ', en: 'Midnight' },
      { kh: 'ទៀបភ្លឺ', en: 'Before Dawn' },
    ],
  },
];

export type Speaker = 'monk' | 'player' | 'spirit';

export interface DialogueLine extends LocalizedText {
  readonly speaker: Speaker;
}

export const SPEAKER_NAMES: Readonly<Record<Speaker, LocalizedText>> = {
  monk: { kh: 'តាអាចារ្យ', en: 'The Old Monk' },
  player: { kh: 'វីរៈ', en: 'Vireak' },
  spirit: { kh: 'សំឡេងខ្សឹប', en: 'A whisper' },
};

/** First conversation with the Old Monk — a two-way exchange (monk ⇄ player). */
export const MONK_DIALOGUE: readonly DialogueLine[] = [
  { speaker: 'monk', kh: 'កូនអើយ! ហេតុអ្វីបានជាចូលមកវត្តនេះទាំងយប់ដូច្នេះ?', en: 'Child! Why do you come to this pagoda in the dead of night?' },
  {
    speaker: 'player',
    kh: 'លោកតា… ខ្ញុំវង្វេងផ្លូវក្នុងព្រៃឫស្សី។ ឃើញពន្លឺចង្កៀង ទើបខ្ញុំដើរចូលមក។ តើទីនេះជាទីណា?',
    en: 'Grandfather… I lost my way in the bamboo forest. I saw lantern light and followed it here. What is this place?',
  },
  {
    speaker: 'monk',
    kh: 'នេះជាវត្តចាស់នៃក្រុងលង្វែក។ ឆ្នាំ ១៥៩៤ សត្រូវបានបាញ់ប្រាក់ដួងចូលក្នុងកំពែងឫស្សី។ អ្នកស្រុកលោភលន់ កាប់បំផ្លាញកំពែងខ្លួនឯង ហើយលង្វែកក៏បែក។',
    en: 'This is the old pagoda of Longvek. In 1594 the enemy fired silver coins into our bamboo walls. Our people, blinded by greed, cut down their own fortress—and Longvek fell.',
  },
  {
    speaker: 'player',
    kh: 'ហេតុអ្វីបានជាទីនេះស្ងាត់ម្ល៉េះ? ខ្ញុំមានអារម្មណ៍ថា មាននរណាម្នាក់កំពុងមើលខ្ញុំពីក្នុងអ័ព្ទ…',
    en: 'Why is it so silent here? I feel someone watching me from inside the fog…',
  },
  {
    speaker: 'monk',
    kh: 'តាំងពីយប់នោះមក វិញ្ញាណស្ត្រីម្នាក់នៅចាំយាមវត្តនេះ។ នាងមិនអាចទៅកាន់សុគតិបានទេ។',
    en: 'Since that night a woman\'s spirit has kept watch over this pagoda. She cannot pass on.',
  },
  { speaker: 'player', kh: 'តើខ្ញុំអាចជួយនាងបានទេ លោកតា?', en: 'Can I help her, Grandfather?' },
  {
    speaker: 'monk',
    kh: 'ចូរស្វែងរកគ្រឿងសក្ការៈទាំងបី — ធូបក្រអូប ទៀនឃ្មុំ និងផ្កាឈូកស — ហើយតម្កល់លើថាសថ្វាយនៅមុខទ្វារ។ ទ្វារនឹងបើកឱ្យអ្នក។',
    en: 'Find the three sacred offerings—incense, a beeswax candle and a white lotus—and lay them on the offering tray before the gate. It will open for you.',
  },
  { speaker: 'player', kh: 'ខ្ញុំនឹងទៅរកគ្រឿងសក្ការៈទាំងនោះ។', en: 'I will find those offerings.' },
  {
    speaker: 'monk',
    kh: 'សាស្ត្រាស្លឹករឹតដែលនៅរាយប៉ាយ នឹងប្រាប់អ្នកពីការពិត។ ចាំថា៖ ពន្លឺចន្លុះការពារអ្នក តែក៏នាំនាងមករកអ្នកដែរ។',
    en: 'The scattered palm-leaf manuscripts will tell you the truth. Remember: torchlight protects you—but it also draws her to you.',
  },
  {
    speaker: 'monk',
    kh: 'បើនាងខិតមកជិត ចូរលុតជង្គង់ ហើយដោតធូបស័ក្តិសិទ្ធិ [C]។ ផ្សែងធូបនឹងទប់នាងបានមួយសន្ទុះ។ ធូបមាននៅរាយប៉ាយក្នុងវត្ត — កុំកាន់លើសពីពីរដើម។',
    en: 'If she draws near, kneel and plant sacred incense [C]. Its smoke will hold her back for a short while. Incense sticks lie scattered about the pagoda—carry no more than two.',
  },
  { speaker: 'player', kh: 'ខ្ញុំនឹងចងចាំ លោកតា។', en: 'I will remember, Grandfather.' },
  {
    speaker: 'monk',
    kh: 'ម្យ៉ាងទៀត… កាលពីយូរយារមកហើយ តាបានបាត់ខ្សែផ្គាំក្បែរចេតិយបាក់ ក្នុងទីប៉ាឆា។ បើកូនរកឃើញ សូមយកមកឱ្យតាវិញផង។',
    en: 'One more thing… long ago I lost my rosary beside the broken stupa in the graveyard. If you find it, please bring it back to me.',
  },
];

/** Talking to the monk again. */
export const MONK_REPEAT_DIALOGUE: readonly DialogueLine[] = [
  { speaker: 'player', kh: 'លោកតា ខ្ញុំគួរធ្វើអ្វីបន្ត?', en: 'Grandfather, what should I do next?' },
  {
    speaker: 'monk',
    kh: 'រកធូបក្រអូប ទៀនឃ្មុំ និងផ្កាឈូកស រួចតម្កល់លើថាសមុខទ្វារ។ ទៅចុះកូន សូមគុណព្រះរតនត្រ័យការពារអ្នក។',
    en: 'Find the incense, the beeswax candle and the white lotus, then lay them on the tray before the gate. Go, child. May the Triple Gem protect you.',
  },
];

/** Returning the rosary: the monk gives the Blessed Katha Amulet. */
export const MONK_ROSARY_DIALOGUE: readonly DialogueLine[] = [
  { speaker: 'player', kh: 'លោកតា ខ្ញុំរកឃើញខ្សែផ្គាំរបស់លោកតាហើយ។', en: 'Grandfather, I found your rosary.' },
  {
    speaker: 'monk',
    kh: 'សាធុ… សាធុ។ កូនមានចិត្តល្អណាស់។ យកខ្សែកថានេះទៅ។ វានឹងការពារកូនពីដៃនាងបានម្តង។',
    en: 'Sadhu… sadhu. You have a good heart, child. Take this Katha amulet. It will shield you from her grasp—once.',
  },
  { speaker: 'player', kh: 'អរគុណលោកតា។ ខ្ញុំនឹងបញ្ចប់ពិធីនេះ។', en: 'Thank you, Grandfather. I will finish the rite.' },
];

/** Talking to the monk after the amulet was given. */
export const MONK_BLESSING_DIALOGUE: readonly DialogueLine[] = [
  {
    speaker: 'monk',
    kh: 'ចូរទៅតាំងពិធីលើអាសនៈ។ ព្រលឹងនាងរង់ចាំការពិត មិនមែនរង់ចាំការសងសឹកទេ។',
    en: 'Go and perform the rite at the altar. Her soul waits for the truth, not for revenge.',
  },
];

/** Hidden Khmer wall inscriptions, legible only through the Bronze Mirror. */
export const INSCRIPTION_TEXTS: readonly LocalizedText[] = [
  { kh: 'ការពិតមិនដែលស្លាប់ឡើយ', en: 'The truth never dies' },
  { kh: 'នាងស្លាប់ដោយសារការក្បត់', en: 'She died because of a betrayal' },
  { kh: 'ទឹក យ័ន្ត កញ្ចក់ — តាមលំដាប់', en: 'Water, yantra, mirror — in that order' },
  { kh: 'ខ្សែផ្គាំនៅក្បែរចេតិយបាក់', en: 'The rosary lies by the broken stupa' },
];

/** Whispers that come from the side opposite to her true approach. */
export const WHISPERS: readonly LocalizedText[] = [
  { kh: 'មកនេះ...', en: 'Come here…' },
  { kh: 'ជួយផង...', en: 'Help me…' },
];

/** Khmer rank titles on the ending summary card. */
export const RANKS = {
  true: { kh: 'អ្នកការពារបន្ទាយលង្វែក', en: 'Guardian of the Longvek Fortress' },
  bittersweet: { kh: 'អ្នកកាន់ទៀនក្នុងរាត្រីវែង', en: 'Candle-Keeper of the Long Night' },
  bad: { kh: 'អ្នករត់គេចពីបណ្តាសា', en: 'One Who Fled the Curse' },
  greedy: { kh: 'ទាសករនៃប្រាក់ដួង', en: 'Slave to the Silver Coins' },
} as const satisfies Record<string, LocalizedText>;

/** Short spoken thoughts of the player at key moments (non-blocking subtitles). */
export const BARKS = {
  illusion: { kh: 'នោះ… នរណានៅក្នុងអ័ព្ទ?', en: 'Who… who is that in the fog?' },
  gateOpen: { kh: 'ទ្វារបើកហើយ… លោកតានិយាយត្រូវ។', en: 'The gate is open… the old man was right.' },
  sealBroken: { kh: 'អូ ទេ… ខ្ញុំបានធ្វើអ្វីទៅហ្នឹង?', en: 'Oh no… what have I done?' },
  monkGone: { kh: 'លោកតា? …គាត់បាត់ទៅណាហើយ?', en: 'Grandfather? …Where has he gone?' },
  firstChase: { kh: 'នាងឃើញខ្ញុំហើយ! រត់!', en: 'She has seen me! Run!' },
  hidden: { kh: 'កុំដកដង្ហើមខ្លាំង…', en: 'Don\'t breathe too loud…' },
  oilLow: { kh: 'ប្រេងជិតអស់ហើយ… ត្រូវរកក្អមប្រេង។', en: 'The oil is almost gone… I must find a jar.' },
  relicsAll: { kh: 'គ្រប់ទាំងបីហើយ។ ត្រូវត្រឡប់ទៅអាសនៈ។', en: 'That is all three. Back to the altar.' },
  cryptOpen: { kh: 'សោថ្មបើកហើយ… មានអ្វីនៅខាងក្នុង?', en: 'The stone lock gave way… what lies inside?' },
  ritualStart: { kh: 'ទៀនទាំងបី… ខ្ញុំមិនត្រូវឱ្យវារលត់ទេ។', en: 'Three candles… I must not let them die.' },
  candleOut: { kh: 'ទៀនរលត់! ឆាប់ឡើង!', en: 'A candle is out! Quickly!' },
  ritualDone: { kh: 'ចប់ហើយ… សូមឱ្យនាងបានទៅកាន់សុគតិ។', en: 'It is done… may she find her peace.' },
  wellWhisper: { kh: '…នរណាហៅឈ្មោះខ្ញុំពីក្នុងអណ្តូង?', en: '…who just whispered my name from the well?' },
  bellRung: { kh: 'សំឡេងកណ្តឹងនឹងទាក់ទាញនាងមកទីនេះ… ត្រូវលាក់ខ្លួន។', en: 'The bell will draw her here… I must hide.' },
  ghostVanished: { kh: 'នាង… បាត់ទៅវិញហើយ? នាងនៅឯណា?', en: 'She… vanished? Where is she now?' },
  gust: { kh: 'ខ្យល់ពន្លត់ចង្កៀងទាំងអស់…', en: 'The wind snuffed out the lanterns…' },
} as const satisfies Record<string, LocalizedText>;

export type BarkKey = keyof typeof BARKS;

export const CHAPTER_TITLES: Readonly<Record<1 | 2 | 3, LocalizedText>> = {
  1: { kh: 'ជំពូកទី ១៖ ការមកដល់', en: 'Chapter I — The Arrival' },
  2: { kh: 'ជំពូកទី ២៖ បណ្តាសាភ្ញាក់ឡើង', en: 'Chapter II — The Awakening' },
  3: { kh: 'ជំពូកទី ៣៖ ពិធីបណ្តេញខ្មោច', en: 'Chapter III — The Banishment Ritual' },
};

/** Static UI strings. */
export const STRINGS = {
  gameTitle: { kh: 'ស្រមោលលង្វែក', en: 'SHADOWS OF LONGVEK' },
  subtitle: { kh: 'លង្វែក ឆ្នាំ ១៥៩៤', en: 'Longvek, 1594' },
  newGame: { kh: 'ចាប់ផ្តើមថ្មី', en: 'New Game' },
  continueGame: { kh: 'បន្តការលេង', en: 'Continue' },
  howToPlay: { kh: 'របៀបលេង', en: 'How to Play' },
  back: { kh: 'ត្រឡប់ក្រោយ', en: 'Back' },
  close: { kh: 'បិទ', en: 'Close' },
  next: { kh: 'បន្ទាប់', en: 'Next' },
  confirm: { kh: 'បញ្ជាក់', en: 'Confirm' },
  understood: { kh: 'យល់ព្រម', en: 'I understand' },
  contentWarningTitle: { kh: 'ការព្រមាន', en: 'Content Warning' },
  contentWarning: {
    kh: 'ហ្គេមនេះមានខ្លឹមសារភ័យរន្ធត់ សំឡេងខ្លាំងភ្លាមៗ និងពន្លឺភ្លឹបភ្លែត។ អ្នកអាចកាត់បន្ថយការភ្ញាក់ផ្អើល និងចលនា នៅក្នុងការកំណត់។',
    en: 'This game contains horror themes, sudden loud sounds and flashing light. You can reduce jumpscares and camera motion in Settings.',
  },
  paused: { kh: 'ផ្អាក', en: 'Paused' },
  resume: { kh: 'បន្តលេង', en: 'Resume' },
  restartCheckpoint: { kh: 'ចាប់ផ្តើមពីចំណុចរក្សាទុក', en: 'Restart Checkpoint' },
  journal: { kh: 'កំណត់ត្រាសាស្ត្រា', en: 'Journal' },
  settings: { kh: 'ការកំណត់', en: 'Settings' },
  controls: { kh: 'ការបញ្ជា', en: 'Controls' },
  returnTitle: { kh: 'ត្រឡប់ទៅទំព័រដើម', en: 'Return to Title' },
  clickToResume: { kh: 'ចុចដើម្បីបន្ត', en: 'Click to continue' },
  masterVolume: { kh: 'សំឡេងទូទៅ', en: 'Master volume' },
  musicVolume: { kh: 'តន្ត្រី និងបរិយាកាស', en: 'Music & ambience' },
  sfxVolume: { kh: 'បែបផែនសំឡេង', en: 'Sound effects' },
  sensitivity: { kh: 'ភាពរហ័សកណ្ដុរ', en: 'Mouse sensitivity' },
  fov: { kh: 'មុំមើល', en: 'Field of view' },
  reduceMotion: { kh: 'កាត់បន្ថយចលនាកាមេរ៉ា', en: 'Reduce motion' },
  reduceJumpscare: { kh: 'កាត់បន្ថយការភ្ញាក់ផ្អើល', en: 'Reduce jumpscare' },
  subtitles: { kh: 'អក្សររត់ភាសាអង់គ្លេស', en: 'English subtitles' },
  journalEmpty: { kh: 'អ្នកមិនទាន់រកឃើញសាស្ត្រាណាមួយនៅឡើយទេ។', en: 'You have not found any manuscripts yet.' },
  manuscriptsLabel: { kh: 'សាស្ត្រា', en: 'Manuscripts' },
  oilLabel: { kh: 'ប្រេងចន្លុះ', en: 'Torch oil' },
  staminaLabel: { kh: 'កម្លាំងរត់', en: 'Stamina' },
  ritualLabel: { kh: 'ពិធីបណ្តេញខ្មោច', en: 'Banishment Ritual' },
  ritualPaused: { kh: 'ទៀនរលត់ — អុជឡើងវិញ!', en: 'A candle is out — relight it!' },
  checkpointSaved: { kh: 'បានរក្សាទុកវឌ្ឍនភាព', en: 'Checkpoint saved' },
  shrineRest: { kh: 'អ្នកបានបួងសួងនៅខ្ទមអ្នកតា ហើយបានសម្រាក', en: 'You prayed at the spirit shrine and rested' },
  shrineBusy: { kh: 'មិនអាចបួងសួងបានទេ ពេលនាងកំពុងតាមអ្នក!', en: 'You cannot pray while she is hunting you!' },
  quality: { kh: 'គុណភាពក្រាហ្វិក', en: 'Graphics quality' },
  qualityLow: { kh: 'ទាប', en: 'Low' },
  qualityMedium: { kh: 'មធ្យម', en: 'Medium' },
  qualityHigh: { kh: 'ខ្ពស់', en: 'High' },
  adaptiveResolution: { kh: 'កែគុណភាពបង្ហាញដោយស្វ័យប្រវត្តិ', en: 'Adaptive resolution' },
  gateOpens: { kh: 'ទ្វារបានបើក…', en: 'The gate creaks open…' },
  torchEmpty: { kh: 'ប្រេងចន្លុះអស់ហើយ…', en: 'Your torch has run dry…' },
  torchRefilled: { kh: 'បានបំពេញប្រេងចន្លុះ', en: 'Torch oil refilled' },
  torchNoOil: { kh: 'គ្មានប្រេងសម្រាប់អុជចន្លុះទេ', en: 'No oil left to light the torch' },
  spiritAwakens: { kh: 'វិញ្ញាណបានភ្ញាក់ឡើង…', en: 'The spirit has awakened…' },
  wrongOrder: { kh: 'ខ្សឹប… «ខុសលំដាប់ហើយ…»', en: 'A whisper… "That is not the order…"' },
  wrongCombination: { kh: 'សោថ្មមិនកម្រើកទេ…', en: 'The stone seal does not move…' },
  cryptOpens: { kh: 'ទ្វារចេតិយរអិលបើក…', en: 'The crypt door grinds open…' },
  ritualBegins: { kh: 'ពិធីចាប់ផ្តើម — ការពារទៀនជ័យ!', en: 'The ritual begins — guard the sacred candles!' },
  ritualComplete: { kh: 'ពិធីបានសម្រេច។ វិញ្ញាណស្ងប់ស្ងាត់…', en: 'The ritual is complete. The spirit falls silent…' },
  candleOut: { kh: 'ទៀនជ័យរលត់!', en: 'A sacred candle has gone out!' },
  coldWind: { kh: 'ខ្យល់ត្រជាក់បក់មក…', en: 'A cold wind stirs…' },
  backGateOpen: { kh: 'ទ្វារក្រោយព្រះវិហារបានបើក', en: 'The Vihara back gate stands open' },
  caught: { kh: 'វិញ្ញាណបានចាប់អ្នក…', en: 'The spirit has claimed you…' },
  respawning: { kh: 'ត្រឡប់ទៅចំណុចរក្សាទុកចុងក្រោយ…', en: 'Returning to the last checkpoint…' },
  ritualCircle: { kh: 'នៅក្នុងព្រះវិហារ វិញ្ញាណមិនអាចប៉ះអ្នកបានទេ', en: 'Inside the Vihara the spirit cannot touch you' },
  altarTitle: { kh: 'អាសនៈបណ្តេញខ្មោច', en: 'The Banishment Altar' },
  altarHint: { kh: 'តម្កល់វត្ថុស័ក្តិសិទ្ធិតាមលំដាប់ត្រឹមត្រូវ', en: 'Place the sacred relics in the proper order' },
  zodiacTitle: { kh: 'សោថ្មរាសី', en: 'The Zodiac Stone Lock' },
  zodiacHint: { kh: 'បង្វិលថ្មទាំងបី រួចចុចបញ្ជាក់', en: 'Turn the three stones, then confirm' },
  monkName: { kh: 'តាអាចារ្យ', en: 'The Old Monk' },
  stats: { kh: 'ស្ថិតិ', en: 'Statistics' },
  statTime: { kh: 'ពេលវេលា', en: 'Time' },
  statManuscripts: { kh: 'សាស្ត្រា', en: 'Manuscripts' },
  statDeaths: { kh: 'ចំនួនដងស្លាប់', en: 'Deaths' },
  endingBadTitle: { kh: 'ចប់បែបបណ្តាសា', en: 'The Cursed Ending' },
  endingBad: {
    kh: 'ទូករសាត់ចេញពីកំពង់ ប៉ុន្តែស្រមោលនាងក្រោកឡើងពីក្រោយខ្នងអ្នក។ បណ្តាសាលង្វែកមិនទាន់រលត់ទេ — វានឹងតាមអ្នករហូតដល់ចុងអាយុ។',
    en: 'The boat slips from the dock, but her shadow rises behind you. Longvek\'s curse is not broken—it will follow you to the end of your days.',
  },
  endingTrueTitle: { kh: 'ចប់បែបបរិបូរណ៍', en: 'The True Ending' },
  endingTrue: {
    kh: 'ព្រះអាទិត្យពណ៌មាសរះលើលង្វែក។ កំពែងឫស្សីដុះឡើងវិញ ហើយវិញ្ញាណនាងឱនក្បាលសំពះអ្នក មុននឹងហោះឡើងទៅកាន់សុគតិភព។',
    en: 'A golden sun rises over Longvek. The bamboo walls grow back, and her spirit bows to you before she ascends toward peace.',
  },
  endingBittersweetTitle: { kh: 'ចប់បែបសោកសៅ', en: 'The Bittersweet Ending' },
  endingBittersweet: {
    kh: 'ពិធីបានសម្រេច ហើយវិញ្ញាណនាងបានរលាយបាត់ក្នុងអ័ព្ទ។ ប៉ុន្តែព្រលឹងនាងមិនទាន់រួចខ្លួនពិតប្រាកដទេ — រាត្រីនៅតែគ្របដណ្តប់លើលង្វែកជារៀងរហូត។',
    en: 'The ritual is complete and her spirit dissolves into the fog. But her soul is not truly free—eternal night still lies over Longvek.',
  },
  rosaryMissed: { kh: 'ខ្សែផ្គាំរបស់តាអាចារ្យមិនត្រូវបានប្រគល់ត្រឡប់ទេ។', en: 'The Old Monk\'s rosary was never returned.' },
  statHidden: { kh: 'ចំនួនដងពួន', en: 'Times hidden' },
  statCoins: { kh: 'ប្រាក់ដួងបណ្តាសា', en: 'Cursed coins' },
  statRank: { kh: 'ឋានៈ', en: 'Rank' },
  chooseDifficulty: { kh: 'ជ្រើសរើសកម្រិត', en: 'Choose your path' },
  story: { kh: 'កម្រិតសាច់រឿង', en: 'Story Mode' },
  storyDesc: { kh: 'វិញ្ញាណដើរយឺតជាង ប្រេងច្រើន ការពួនងាយជាង', en: 'A slower spirit, more oil, forgiving stealth' },
  nightmare: { kh: 'កម្រិតសុបិនអាក្រក់', en: 'Nightmare Mode' },
  nightmareDesc: { kh: 'វិញ្ញាណលឿនជាង ប្រេងខ្វះ ទីតាំងវត្ថុប្តូរគ្រប់ពេល', en: 'A faster spirit, scarce oil, shuffled item placement' },
  coinsLabel: { kh: 'ប្រាក់ដួង', en: 'Coins' },
  incenseLabel: { kh: 'ធូបការពារ', en: 'Wards' },
  amuletLabel: { kh: 'ខ្សែកថា', en: 'Amulet' },
  breathLabel: { kh: 'ទប់ដង្ហើម', en: 'Hold breath' },
  holdSpace: { kh: 'សង្កត់ [Space] ដើម្បីទប់ដង្ហើម!', en: 'Hold [Space] to hold your breath!' },
  wardPlaced: { kh: 'ធូបការពារត្រូវបានដោត', en: 'Incense ward planted' },
  noIncense: { kh: 'អ្នកគ្មានធូបការពារទេ', en: 'You have no incense sticks' },
  wardLocked: { kh: 'តាអាចារ្យមិនទាន់បង្រៀនពិធីការពារទេ', en: 'The Old Monk has not taught you the ward yet' },
  incenseFull: { kh: 'អ្នកកាន់ធូបពេញហើយ (២)', en: 'You already carry two incense sticks' },
  incenseTaken: { kh: 'ទទួលបានធូបស័ក្តិសិទ្ធិ', en: 'Sacred incense stick' },
  coinTaken: { kh: 'ប្រាក់ដួងបណ្តាសា… ខ្យល់ត្រជាក់បក់កាត់ខ្នង', en: 'A cursed coin… a chill runs down your spine' },
  amuletSaved: { kh: 'ខ្សែកថាបែកខ្ចាយ ហើយបានសង្គ្រោះជីវិតអ្នក!', en: 'The Katha amulet shatters—it saved your life!' },
  rosaryFound: { kh: 'បានរកឃើញខ្សែផ្គាំរបស់តាអាចារ្យ', en: 'You found the Old Monk\'s rosary' },
  amuletReceived: { kh: 'ទទួលបានខ្សែកថាការពារខ្លួន', en: 'Received the Blessed Katha Amulet' },
  gasped: { kh: 'អ្នកដកដង្ហើមខ្លាំង… នាងឮហើយ!', en: 'You gasp… she heard you!' },
  mirrorHint: { kh: 'កញ្ចក់បុរាណ៖ សង្កត់ [Q] ដើម្បីមើលការពិត', en: 'Bronze Mirror: hold [Q] to see the truth' },
  reduceFlashes: { kh: 'កាត់បន្ថយពន្លឺផ្លេកបន្ទោរ', en: 'Reduce flashes (lightning)' },
  mirrorHoldSetting: { kh: 'កញ្ចក់៖ សង្កត់ Q (បិទ = ចុចបិទ/បើក)', en: 'Mirror: hold Q (off = toggle)' },
  comfortTitle: { kh: 'ភាពស្រួលភ្នែក', en: 'Visual Comfort' },
  comfortPrompt: { kh: 'សូមជ្រើសរើសរបៀបបង្ហាញរូបភាព។ អ្នកអាចប្តូរវាបានគ្រប់ពេលក្នុងការកំណត់។', en: 'Choose how the image is presented. You can change this at any time in Settings.' },
  comfortClean: { kh: 'ច្បាស់ស្អាត', en: 'Clean' },
  comfortCleanDesc: { kh: 'រូបភាពច្បាស់ ស្ងប់ភ្នែក (ណែនាំ)', en: 'Sharp, calm image (recommended)' },
  comfortCinematic: { kh: 'បែបភាពយន្ត', en: 'Cinematic' },
  comfortCinematicDesc: { kh: 'មានគ្រាប់ហ្វីល និងអ័ព្ទច្រើនជាង', en: 'Film grain and more mist' },
  comfortCustom: { kh: 'កំណត់ដោយខ្លួនឯង', en: 'Custom' },
  fxGrain: { kh: 'គ្រាប់ហ្វីល', en: 'Film grain' },
  fxVignette: { kh: 'ស្រមោលគែមអេក្រង់', en: 'Vignette' },
  fxMist: { kh: 'អ័ព្ទ', en: 'Mist' },
  fxBloom: { kh: 'រស្មីពន្លឺ', en: 'Bloom' },
  fxFlicker: { kh: 'ភ្លើងចន្លុះញ័រ', en: 'Torch flicker' },
  fxHeadBob: { kh: 'ចលនាក្បាលពេលដើរ', en: 'Head-bob' },
  fxShake: { kh: 'ការញ័រកាមេរ៉ា', en: 'Camera shake' },
  fxHallucinations: { kh: 'ការមើលឃើញបំភាន់ភ្នែក', en: 'Hallucinations' },
  fxLightning: { kh: 'ពន្លឺផ្លេកបន្ទោរ', en: 'Lightning' },
  howToPlayBody: {
    kh: 'ស្វែងរកគ្រឿងសក្ការៈ វត្ថុស័ក្តិសិទ្ធិ និងសាស្ត្រាស្លឹករឹតទាំង ៨។ ចន្លុះជួយឱ្យអ្នកមើលឃើញ តែវិញ្ញាណក៏ឃើញអ្នកដែរ។ ពន្លត់ចន្លុះ ហើយពួនពេលនាងខិតជិត។',
    en: 'Find the offerings, the sacred relics and all 8 palm-leaf manuscripts. Your torch lets you see—but it lets her see you too. Put it out and hide when she draws near.',
  },
} as const satisfies Record<string, LocalizedText>;

export const CONTROLS_LIST: readonly { readonly key: string; readonly action: LocalizedText }[] = [
  { key: 'W A S D', action: { kh: 'ដើរ', en: 'Move' } },
  { key: 'Shift', action: { kh: 'រត់ (ប្រើកម្លាំង)', en: 'Sprint (uses stamina)' } },
  { key: 'Mouse', action: { kh: 'មើលជុំវិញ', en: 'Look around' } },
  { key: 'F', action: { kh: 'អុជ / ពន្លត់ចន្លុះ', en: 'Light / extinguish torch' } },
  { key: 'E', action: { kh: 'ធ្វើសកម្មភាព / ពួន / អាន', en: 'Interact / hide / read' } },
  { key: 'V', action: { kh: 'ប្តូរទិដ្ឋភាព (ខ្លួនឯង / ពីក្រោយ)', en: 'Switch first / third person' } },
  { key: 'Q', action: { kh: 'កញ្ចក់បុរាណ (មើលការពិត)', en: 'Bronze Mirror vision' } },
  { key: 'C', action: { kh: 'ដោតធូបការពារ', en: 'Plant a sacred incense ward' } },
  { key: 'Space', action: { kh: 'ទប់ដង្ហើមពេលពួន', en: 'Hold breath while hiding' } },
  { key: 'Esc', action: { kh: 'ផ្អាក / បិទផ្ទាំង', en: 'Pause / close panel' } },
];

export type ObjectiveKey =
  | 'talkMonk'
  | 'offerings'
  | 'placeOfferings'
  | 'enterVihara'
  | 'relics'
  | 'returnAltar'
  | 'placeRelics'
  | 'ritual'
  | 'boat';

/** Objective text; `n` is substituted for counted objectives. */
export function objectiveText(key: ObjectiveKey, n = 0): LocalizedText {
  const kmDigits = (v: number): string => String(v).replace(/\d/g, (d) => '០១២៣៤៥៦៧៨៩'[Number(d)] ?? d);
  switch (key) {
    case 'talkMonk':
      return { kh: 'និយាយជាមួយតាអាចារ្យក្បែរសាលា', en: 'Speak with the Old Monk by the pavilion' };
    case 'offerings':
      return { kh: `ស្វែងរកគ្រឿងសក្ការៈ (${kmDigits(n)}/៣)`, en: `Find the Sacred Offerings (${n}/3)` };
    case 'placeOfferings':
      return { kh: 'តម្កល់គ្រឿងសក្ការៈលើថាសថ្វាយមុខទ្វារ', en: 'Lay the offerings on the tray before the gate' };
    case 'enterVihara':
      return { kh: 'ចូលទៅក្នុងព្រះវិហារធំ', en: 'Enter the Main Vihara' };
    case 'relics':
      return { kh: `ប្រមូលវត្ថុស័ក្តិសិទ្ធិ (${kmDigits(n)}/៣)`, en: `Gather the Sacred Relics (${n}/3)` };
    case 'returnAltar':
      return { kh: 'ត្រឡប់ទៅអាសនៈក្នុងព្រះវិហារ', en: 'Return to the altar in the Vihara' };
    case 'placeRelics':
      return { kh: 'តម្កល់វត្ថុស័ក្តិសិទ្ធិលើអាសនៈតាមលំដាប់', en: 'Place the relics on the altar in order' };
    case 'ritual':
      return { kh: 'ការពារទៀនជ័យរហូតដល់ពិធីចប់', en: 'Guard the sacred candles until the rite is done' };
    case 'boat':
      return { kh: 'ទៅកាន់ទូកនៅកំពង់ទូកខាងក្រោយ', en: 'Reach the boat at the riverside dock' };
  }
}

export function toKhmerDigits(v: number | string): string {
  return String(v).replace(/\d/g, (d) => '០១២៣៤៥៦៧៨៩'[Number(d)] ?? d);
}

export function itemPickedText(item: ItemId): LocalizedText {
  const name = ITEM_NAMES[item];
  return { kh: `ទទួលបាន ${name.kh}`, en: `Obtained: ${name.en}` };
}

export function missedManuscriptsText(missed: number): LocalizedText {
  return {
    kh: `អ្នកខកខានសាស្ត្រាចំនួន ${toKhmerDigits(missed)}។`,
    en: `You missed ${missed} manuscript${missed === 1 ? '' : 's'}.`,
  };
}

/** Interaction prompts. */
export const PROMPTS = {
  read: { kh: 'អានសាស្ត្រាស្លឹករឹត', en: 'Read the palm-leaf manuscript' },
  talkMonk: { kh: 'និយាយជាមួយតាអាចារ្យ', en: 'Talk to the Old Monk' },
  hideBamboo: { kh: 'ពួនក្នុងគុម្ពឫស្សី', en: 'Hide in the bamboo thicket' },
  hideCabinet: { kh: 'ពួនក្នុងទូឈើ', en: 'Hide in the wooden cabinet' },
  leaveHiding: { kh: 'ចេញពីកន្លែងពួន', en: 'Leave the hiding spot' },
  oilJar: { kh: 'បំពេញប្រេងចន្លុះ', en: 'Refill torch oil (+35%)' },
  oilFull: { kh: 'ចន្លុះនៅពេញប្រេង — ទុកសិន', en: 'Torch is full — save this oil for later' },
  trayNeeds: { kh: 'ថាសថ្វាយ — ត្រូវការគ្រឿងសក្ការៈ ៣', en: 'Offering Tray — needs all 3 offerings' },
  trayPlace: { kh: 'តម្កល់គ្រឿងសក្ការៈ', en: 'Lay the offerings on the tray' },
  gateSealed: { kh: 'ទ្វារត្រូវបានរនុកបិទ', en: 'The gate is barred' },
  touchSeal: { kh: 'ប៉ះត្រាបណ្តាសា', en: 'Touch the cursed seal' },
  altarNeeds: { kh: 'អាសនៈ — ត្រូវការវត្ថុស័ក្តិសិទ្ធិ ៣', en: 'Altar — needs the 3 sacred relics' },
  altarBegin: { kh: 'ចាប់ផ្តើមពិធីបណ្តេញខ្មោច', en: 'Begin the banishment ritual' },
  altarPlace: { kh: 'តម្កល់វត្ថុស័ក្តិសិទ្ធិ', en: 'Place the sacred relics' },
  altarActive: { kh: 'ពិធីកំពុងប្រព្រឹត្តទៅ…', en: 'The ritual is under way…' },
  altarDone: { kh: 'ពិធីបានសម្រេច', en: 'The ritual is complete' },
  zodiacLock: { kh: 'ពិនិត្យសោថ្មរាសី', en: 'Examine the zodiac stone lock' },
  relightCandle: { kh: 'អុជទៀនជ័យឡើងវិញ', en: 'Relight the sacred candle' },
  boardBoat: { kh: 'ចុះទូក ហើយចាកចេញ', en: 'Board the boat and leave' },
  boatBarred: { kh: 'ទូកត្រូវបានចងជាប់ — ទ្វារក្រោយនៅបិទ', en: 'The boat is moored — the back gate is still barred' },
  pickUp: { kh: 'រើស', en: 'Pick up' },
  pickRosary: { kh: 'រើសខ្សែផ្គាំបុរាណ', en: 'Pick up the ancient rosary' },
  takeCoin: { kh: 'រើសប្រាក់ដួង (បណ្តាសា)', en: 'Take the silver coin (cursed)' },
  takeIncense: { kh: 'រើសធូបស័ក្តិសិទ្ធិ', en: 'Take the sacred incense stick' },
  incenseFull: { kh: 'កាន់ធូបពេញហើយ (២)', en: 'You already carry two incense sticks' },
  ringBell: { kh: 'ទាញខ្សែវាយកណ្តឹង', en: 'Pull the rope to ring the bell' },
  prayShrine: { kh: 'បួងសួងនៅខ្ទមអ្នកតា (សម្រាក)', en: 'Pray at the spirit shrine (rest)' },
  lookWell: { kh: 'មើលចុះក្នុងអណ្តូង', en: 'Look down into the well' },
} as const satisfies Record<string, LocalizedText>;

export function pickUpPrompt(item: ItemId): LocalizedText {
  const name = ITEM_NAMES[item];
  return { kh: `រើស${name.kh}`, en: `Pick up the ${name.en}` };
}
