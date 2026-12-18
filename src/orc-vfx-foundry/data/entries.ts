import {
  EBoardPreloadFlags,
  EVfxAnchorKind,
  EVfxContentKind,
  EVfxDeliveryKind,
  EVfxEntryFlags,
  EVfxFamilyFlags,
  EVfxFlagsExtra,
  EVfxLoadPolicy,
  EVfxRecipeCategory,
  EVfxTypeFlags,
  createDefaultStyle,
  type ILocalizedEntry,
  type IVfxEntry,
  type IVfxRecipe,
} from '../contracts/types';
import { FOUNDRY_PACK_ID, FOUNDRY_RECIPES } from './recipes';

interface IEntryTemplate {
  type: EVfxTypeFlags;
  flags: EVfxEntryFlags;
  anchor: EVfxAnchorKind;
  durationMs: number;
  cost: number;
  priority: number;
  cooldownMs: number;
  load: EVfxLoadPolicy;
  preload: EBoardPreloadFlags;
}

const TEMPLATE_BURST: IEntryTemplate = {
  type: EVfxTypeFlags.Burst,
  flags:
    EVfxEntryFlags.Enabled |
    EVfxEntryFlags.BuiltIn |
    EVfxEntryFlags.Positional |
    EVfxEntryFlags.Shared,
  anchor: EVfxAnchorKind.Cell,
  durationMs: 900,
  cost: 10,
  priority: 20,
  cooldownMs: 60,
  load: EVfxLoadPolicy.Resident,
  preload: EBoardPreloadFlags.Idle,
};

const TEMPLATE_AURA: IEntryTemplate = {
  type: EVfxTypeFlags.Aura,
  flags:
    EVfxEntryFlags.Enabled |
    EVfxEntryFlags.Loops |
    EVfxEntryFlags.BuiltIn |
    EVfxEntryFlags.Positional |
    EVfxEntryFlags.Shared,
  anchor: EVfxAnchorKind.Actor,
  durationMs: 0,
  cost: 20,
  priority: 30,
  cooldownMs: 0,
  load: EVfxLoadPolicy.OnDemand,
  preload: EBoardPreloadFlags.Cinematic,
};

const TEMPLATE_DECAL: IEntryTemplate = {
  type: EVfxTypeFlags.Decal,
  flags:
    EVfxEntryFlags.Enabled |
    EVfxEntryFlags.Loops |
    EVfxEntryFlags.BuiltIn |
    EVfxEntryFlags.Positional |
    EVfxEntryFlags.Shared |
    EVfxEntryFlags.GroundDecal |
    EVfxEntryFlags.FitsFootprint,
  anchor: EVfxAnchorKind.Cell,
  durationMs: 0,
  cost: 6,
  priority: 15,
  cooldownMs: 0,
  load: EVfxLoadPolicy.Resident,
  preload: EBoardPreloadFlags.Idle,
};

const TEMPLATE_PROJECTILE: IEntryTemplate = {
  type: EVfxTypeFlags.Projectile,
  flags:
    EVfxEntryFlags.Enabled |
    EVfxEntryFlags.BuiltIn |
    EVfxEntryFlags.Positional |
    EVfxEntryFlags.Shared,
  anchor: EVfxAnchorKind.Between,
  durationMs: 0,
  cost: 12,
  priority: 25,
  cooldownMs: 0,
  load: EVfxLoadPolicy.OnDemand,
  preload: EBoardPreloadFlags.Idle,
};

const TEMPLATE_BEAM: IEntryTemplate = {
  type: EVfxTypeFlags.Beam,
  flags:
    EVfxEntryFlags.Enabled |
    EVfxEntryFlags.Loops |
    EVfxEntryFlags.BuiltIn |
    EVfxEntryFlags.Positional |
    EVfxEntryFlags.Shared,
  anchor: EVfxAnchorKind.Between,
  durationMs: 0,
  cost: 8,
  priority: 22,
  cooldownMs: 0,
  load: EVfxLoadPolicy.Resident,
  preload: EBoardPreloadFlags.Idle,
};

interface ILocalizedPair {
  name: ILocalizedEntry;
  desc: ILocalizedEntry;
}

const LOCALIZATIONS: Readonly<Record<string, ILocalizedPair>> = {
  'spell.arcane-missile': {
    name: {
      en: 'Arcane Missile',
      es: 'Proyectil Arcano',
      de: 'Arkanes Geschoss',
      fr: 'Projectile arcanique',
      zh: '奥术飞弹',
      jp: '秘術の矢',
    },
    desc: {
      en: 'Luminous violet-cyan dart with a tapered ribbon trail and cast sigil.',
      es: 'Dardo violeta y cian luminoso con estela afilada y sigilo de lanzamiento.',
      de: 'Leuchtender violett-zyanfarbener Pfeil mit spitzem Schweif und Wirksiegel.',
      fr: 'Trait violet-cyan lumineux doté d’un ruban effilé et d’un sceau d’incantation.',
      zh: '伴随施法符印与渐细光带的紫青色奥术飞矢。',
      jp: '詠唱印と先細りの光帯を伴う紫蒼の秘術弾。',
    },
  },
  'spell.arcane-missile.impact': {
    name: {
      en: 'Arcane Missile Impact',
      es: 'Impacto de Proyectil Arcano',
      de: 'Einschlag des Arkanen Geschosses',
      fr: 'Impact de projectile arcanique',
      zh: '奥术飞弹命中',
      jp: '秘術の矢・着弾',
    },
    desc: {
      en: 'Crisp arcane sigil burst with scattering violet-cyan motes.',
      es: 'Estallido de sigilo arcano con motas violeta y cian.',
      de: 'Scharfer arkaner Siegelausbruch mit zerstreuten Lichtfunken.',
      fr: 'Éclat net de sceau arcanique accompagné de particules lumineuses.',
      zh: '清脆的奥术符印爆裂与四散的紫青微粒。',
      jp: '鮮烈な秘術印の炸裂と散らばる光の粒。',
    },
  },
  'spell.arcane-barrage': {
    name: {
      en: 'Arcane Barrage',
      es: 'Descarga Arcana',
      de: 'Arkanes Sperrfeuer',
      fr: 'Barrage arcanique',
      zh: '奥术弹幕',
      jp: '秘術の弾幕',
    },
    desc: {
      en: 'Hundreds of staggered arcane missiles weaving along randomized cubic Bezier arcs with controlled easing.',
      es: 'Cientos de proyectiles arcanos escalonados que describen curvas Bézier cúbicas aleatorias con aceleración controlada.',
      de: 'Hunderte versetzte arkane Geschosse auf zufälligen kubischen Bézier-Bögen mit kontrollierter Beschleunigung.',
      fr: 'Des centaines de projectiles arcaniques décalés suivant des courbes de Bézier cubiques aléatoires à lissage maîtrisé.',
      zh: '数百枚错峰齐射的奥术飞弹，沿随机三次贝塞尔曲线以受控缓动掠向目标或落区。',
      jp: '数百発の秘術弾が起点付近から時間差で放たれ、緩急をつけたランダムな三次ベジェ曲線を描いて殺到する。',
    },
  },
  'spell.arcane-barrage.impact': {
    name: {
      en: 'Arcane Barrage Impact',
      es: 'Impacto de Descarga Arcana',
      de: 'Einschlag des Arkanen Sperrfeuers',
      fr: 'Impact de barrage arcanique',
      zh: '奥术弹幕落点爆裂',
      jp: '秘術の弾幕・着弾',
    },
    desc: {
      en: 'Cascading arcane shockwave ring and shattered rune burst across the barrage impact zone.',
      es: 'Onda expansiva arcana en cascada y estallido rúnico en toda la zona de impacto.',
      de: 'Kaskadierende arkane Druckwelle und zersplitterndes Runensiegel über der Einschlagszone.',
      fr: 'Onde de choc arcanique en cascade et éclat runique sur toute la zone de bombardement.',
      zh: '在弹幕落区绽放的连锁奥术冲击环与碎裂符印。',
      jp: '弾幕の着弾域に連鎖して広がる秘術の衝撃輪と砕ける印。',
    },
  },
  'spell.fireball': {
    name: {
      en: 'Fireball',
      es: 'Bola de Fuego',
      de: 'Feuerball',
      fr: 'Boule de feu',
      zh: '火球术',
      jp: '火球',
    },
    desc: {
      en: 'Arcing blazing fire orb with scorching ribbon trail and ember sparks.',
      es: 'Orbe ígneo en arco con estela ardiente y chispas de brasa.',
      de: 'Bogenförmig fliegender Feuerball mit glühender Spur und Funken.',
      fr: 'Orbe de feu en arc avec traînée brûlante et braises volantes.',
      zh: '沿抛物线疾飞的炽烈火球，拖曳灼热光带与余烬。',
      jp: '弧を描いて飛翔する炎球と灼熱の軌跡・火の粉。',
    },
  },
  'spell.fireball.impact': {
    name: {
      en: 'Fireball Impact',
      es: 'Explosión de Bola de Fuego',
      de: 'Feuerball-Explosion',
      fr: 'Détonation de boule de feu',
      zh: '火球术爆裂',
      jp: '火球・炸裂',
    },
    desc: {
      en: 'Spherical fire detonation shell, shockwave ground ring, sparks, and lingering smoke.',
      es: 'Cúpula de fuego expansiva, onda de choque terrestre, chispas y humo.',
      de: 'Sphärische Feuerexplosion mit Druckwelle, Funkenregen und Rauchfahne.',
      fr: 'Dôme de flammes, onde de choc au sol, étincelles et fumée persistante.',
      zh: '球形烈焰爆裂外壳、地面冲击环、飞溅火花与袅袅余烟。',
      jp: '球状の炎殻、地を這う衝撃輪、火花、残煙が広がる炸裂。',
    },
  },
  'spell.frost-nova': {
    name: {
      en: 'Frost Nova',
      es: 'Nova de Escarcha',
      de: 'Frostnova',
      fr: 'Nova de givre',
      zh: '冰霜新星',
      jp: '氷結の波動',
    },
    desc: {
      en: 'Expanding glacial ring with erupting crystal shards and lingering cold mist.',
      es: 'Anillo glacial en expansión con fragmentos de hielo y neblina gélida.',
      de: 'Ausbreitender Eisring mit hervorbrechenden Kristallen und Kältenebel.',
      fr: 'Anneau glacial en expansion, éclats de cristal et brume glacée.',
      zh: '向外扩散的寒冰光环，伴随破土冰晶与凛冽寒雾。',
      jp: '広がる氷輪と噴き上がる氷晶、冷たい霧。',
    },
  },
  'spell.lightning-bolt': {
    name: {
      en: 'Lightning Bolt',
      es: 'Relámpago',
      de: 'Blitzstrahl',
      fr: 'Éclair',
      zh: '闪电束',
      jp: '稲妻の矢',
    },
    desc: {
      en: 'Kinked lightning beam with forked arc, strike flash, and ground scorch.',
      es: 'Haz de rayo quebrado con ramificación, destello y marca quemada.',
      de: 'Gezackter Blitzstrahl mit Verzweigung, Einschlagblitz und Brandmal.',
      fr: 'Faisceau d’éclair brisé avec ramification, flash et brûlure au sol.',
      zh: '曲折奔涌的电弧光束，伴随分支闪电、强光与地面焦痕。',
      jp: '鋭く折れ曲がる雷光と分岐電弧、閃光と焦げ跡。',
    },
  },
  'spell.chain-lightning': {
    name: {
      en: 'Chain Lightning',
      es: 'Cadena de Relámpagos',
      de: 'Kettenblitz',
      fr: 'Chaîne d’éclairs',
      zh: '连锁闪电',
      jp: '連鎖稲妻',
    },
    desc: {
      en: 'Multi-hop lightning arcs leaping across three target cells with staggered pulses.',
      es: 'Arcos eléctricos en cadena que saltan entre tres casillas con pulsos escalonados.',
      de: 'Mehrstufige Blitzbögen zwischen drei Zielzellen mit versetzten Impulsen.',
      fr: 'Arcs électriques bondissant sur trois cases cibles en impulsions décalées.',
      zh: '在三个目标格间依次跃迁的多段连锁电弧。',
      jp: '三つの目標マスへ時間差で跳躍する連鎖電撃。',
    },
  },
  'spell.radiant-smite': {
    name: {
      en: 'Radiant Smite',
      es: 'Castigo Radiante',
      de: 'Strahlender Schlag',
      fr: 'Châtiment radieux',
      zh: '光耀惩击',
      jp: '聖光の裁き',
    },
    desc: {
      en: 'Vertical golden-ivory light pillar, burst flash, and ascending divine motes.',
      es: 'Pilar vertical de luz dorada, destello y motas divinas ascendentes.',
      de: 'Senkrechte goldene Lichtsäule mit Blitz und aufsteigenden Lichtfunken.',
      fr: 'Pilier de lumière dorée vertical, éclat et poussières divines ascendantes.',
      zh: '自天而降的金白圣光柱，伴随爆闪与升腾圣辉微粒。',
      jp: '天より降る黄金の光の柱と閃光、昇る聖なる光の粒。',
    },
  },
  'spell.healing-circle': {
    name: {
      en: 'Healing Circle',
      es: 'Círculo de Sanación',
      de: 'Heilkreis',
      fr: 'Cercle de soin',
      zh: '治愈法阵',
      jp: '癒やしの円陣',
    },
    desc: {
      en: 'Rotating procedural glyph sigil with soft green-gold pillar and gentle pulse.',
      es: 'Sigilo giratorio en el suelo con pilar verde-dorado y pulso sereno.',
      de: 'Rotierendes Glyphensiegel mit sanfter grüngoldener Lichtsäule.',
      fr: 'Sceau runique rotatif au sol, colonne vert et or et pulsation douce.',
      zh: '缓缓旋转的地面符文法阵、柔和青金光柱与升腾微光。',
      jp: '回転する紋章陣と柔らかな緑金の光柱、穏やかな脈動。',
    },
  },
  'spell.aegis': {
    name: {
      en: 'Aegis Ward',
      es: 'Égida Protectora',
      de: 'Ägis-Schutzschild',
      fr: 'Égide protectrice',
      zh: '守护神盾',
      jp: '守護の障壁',
    },
    desc: {
      en: 'Looping hemispherical force-arcane ward dome with crisp fresnel rim and base seal.',
      es: 'Cúpula protectora arcana en bucle con borde Fresnel y sello inferior.',
      de: 'Schleifende halbkreisförmige Kraftkuppel mit Fresnel-Saum und Bodensiegel.',
      fr: 'Dôme protecteur de force en boucle avec liseré de Fresnel et sceau au sol.',
      zh: '持续环绕角色的力场奥术穹顶，带有锐利菲涅尔边缘与底座符印。',
      jp: '鋭い縁光と足元の印を備えた持続型の力場ドーム。',
    },
  },
  'spell.wall-of-fire': {
    name: {
      en: 'Wall of Fire',
      es: 'Muro de Fuego',
      de: 'Feuerwand',
      fr: 'Mur de feu',
      zh: '火墙术',
      jp: '炎の壁',
    },
    desc: {
      en: 'Looping curtain of rising flame anchored along a ground line with embers.',
      es: 'Cortina continua de llamas ascendentes a lo largo de una línea con brasas.',
      de: 'Dauerhafter Flammenvorhang entlang einer Bodenlinie mit glühenden Funken.',
      fr: 'Rideau de flammes persistant le long d’un segment au sol avec braises.',
      zh: '沿地面线段持续升腾的烈焰帷幕与翻涌火星。',
      jp: '地面の直線に沿って立ち上り続ける炎の幕と火の粉。',
    },
  },
  'spell.cone-of-cold': {
    name: {
      en: 'Cone of Cold',
      es: 'Cono de Frío',
      de: 'Kältekegel',
      fr: 'Cône de froid',
      zh: '寒冰锥',
      jp: '冷気の円錐',
    },
    desc: {
      en: 'Frost cone ground decal paired with sweeping cold mist and spraying ice shards.',
      es: 'Cono de escarcha en el suelo con ráfaga de niebla helada y esquirlas.',
      de: 'Frostkegel am Boden mit kalter Nebelströmung und Eissplittern.',
      fr: 'Cône de givre au sol accompagné d’un flux de brume glacée et d’éclats.',
      zh: '地面扇形寒霜印记、席卷而出的冰雾与飞射冰片。',
      jp: '地面の霜円錐と吹き抜ける冷気霧、飛び散る氷片。',
    },
  },
  'spell.acid-breath': {
    name: {
      en: 'Acid Breath',
      es: 'Aliento Ácido',
      de: 'Säureatem',
      fr: 'Souffle acide',
      zh: '酸液吐息',
      jp: '酸のブレス',
    },
    desc: {
      en: 'Corrosive yellow-green cone spray leaving a bubbling acid puddle.',
      es: 'Ráfaga cónica corrosiva verde amarillento con charco burbujeante.',
      de: 'Ätzender gelbgrüner Sprühkegel mit blubbernder Säurelache.',
      fr: 'Jet conique corrosif vert acide formant une flaque bouillonnante.',
      zh: '黄绿色腐蚀酸液喷吐锥与末端翻泡的酸池。',
      jp: '黄緑の腐食飛沫の円錐と泡立つ酸の水たまり。',
    },
  },
  'spell.shadow-bolt': {
    name: {
      en: 'Shadow Bolt',
      es: 'Descarga Sombría',
      de: 'Schattenblitz',
      fr: 'Trait d’ombre',
      zh: '暗影箭',
      jp: '影の矢',
    },
    desc: {
      en: 'Restrained charcoal-violet projectile trailed by wispy necrotic tendrils.',
      es: 'Proyectil violeta oscuro con estela tenue de humo necrótico.',
      de: 'Gedämpftes dunkelviolettes Geschoss mit rauchigen Schattenschlieren.',
      fr: 'Projectile violet sombre suivi de volutes nécrotiques vaporeuses.',
      zh: '内敛的炭紫色暗影飞箭与轻缕死灵烟尾。',
      jp: '控えめな暗紫色の弾体とたなびく影の煙尾。',
    },
  },
  'spell.shadow-bolt.impact': {
    name: {
      en: 'Shadow Bolt Impact',
      es: 'Impacto de Descarga Sombría',
      de: 'Schattenblitz-Einschlag',
      fr: 'Impact de trait d’ombre',
      zh: '暗影箭命中',
      jp: '影の矢・着弾',
    },
    desc: {
      en: 'Cold violet-rimmed necrotic impact ring and fading umbral shroud.',
      es: 'Anillo necrótico de borde violeta frío y velo umbrío fugaz.',
      de: 'Kaltviolett gesäumter nekrotischer Ring mit verblassendem Schatten.',
      fr: 'Anneau nécrotique au liseré violet froid et voile d’ombre persistant.',
      zh: '寒紫边缘的死灵冲击环与渐散的幽暗雾幕。',
      jp: '冷たい紫縁の死霊衝撃輪と消えゆく影の帳。',
    },
  },
  'spell.entangle': {
    name: {
      en: 'Entangle',
      es: 'Enmarañar',
      de: 'Verstricken',
      fr: 'Enchevêtrement',
      zh: '纠缠术',
      jp: '絡みつき',
    },
    desc: {
      en: 'Primal ground ring with emerging vine strands and rising leaf motes.',
      es: 'Círculo primordial con zarzas emergentes y motas de hojas ascendentes.',
      de: 'Urzeitlicher Bodenring mit sprießenden Ranken und steigenden Blattfunken.',
      fr: 'Cercle primordial d’où jaillissent lianes et particules de feuillage.',
      zh: '破土蔓生的自然藤蔓环与升腾的琥珀青叶微粒。',
      jp: '芽吹く茨の蔓と舞い上がる葉の粒を描く自然陣。',
    },
  },
  'spell.magic-missile-volley': {
    name: {
      en: 'Magic Missile Volley',
      es: 'Descarga de Proyectiles Mágicos',
      de: 'Magische Geschoss-Salve',
      fr: 'Salve de projectiles magiques',
      zh: '魔法飞弹齐射',
      jp: '魔力弾の一斉射',
    },
    desc: {
      en: 'Four staggered force darts arcing along curved paths with shimmering trails.',
      es: 'Cuatro dardos de fuerza escalonados en trayectorias curvas con estelas.',
      de: 'Vier versetzte Kraftpfeile auf geschwungenen Bahnen mit schimmernden Spuren.',
      fr: 'Quatre traits de force décalés aux courbes gracieuses et traînées lumineuses.',
      zh: '四枚错落弧飞的力场魔弹与流光尾迹。',
      jp: '時間差で弧を描いて飛ぶ四本の力場魔弾。',
    },
  },
  'spell.magic-missile-volley.impact': {
    name: {
      en: 'Magic Missile Volley Impact',
      es: 'Impacto de Salva Mágica',
      de: 'Einschlag der Geschoss-Salve',
      fr: 'Impact de salve magique',
      zh: '魔法飞弹齐射命中',
      jp: '魔力弾一斉射・着弾',
    },
    desc: {
      en: 'Crisp concentric force ripples and sharp impact pops.',
      es: 'Ondas concéntricas de fuerza y destellos nítidos de impacto.',
      de: 'Scharfe konzentrische Kraftwellen und helle Einschlagfunken.',
      fr: 'Ondes de force concentriques nettes et éclats d’impact vifs.',
      zh: '利落的同心力场波纹与清脆冲击火花。',
      jp: '鮮明な同心円状の力場波紋と鋭い着弾火花。',
    },
  },
  'spell.thunderwave': {
    name: {
      en: 'Thunderwave',
      es: 'Onda Atronadora',
      de: 'Donnerwoge',
      fr: 'Onde de tonnerre',
      zh: '雷鸣波',
      jp: '雷鳴波',
    },
    desc: {
      en: 'Instant expanding force ring, pressure shell, ground dust, and static crackle.',
      es: 'Anillo de fuerza expansivo, cúpula de presión, polvo y chispas estáticas.',
      de: 'Sofortige Druckwelle mit Kraftkuppel, Staubring und elektrischem Knistern.',
      fr: 'Anneau de force instantané, dôme de pression, poussière et crépitements.',
      zh: '瞬发扩张的力场冲击环、气浪穹顶、扬尘与电火花。',
      jp: '瞬時に広がる力場波と圧力殻、砂塵と静電火花。',
    },
  },
  'spell.portal-gate': {
    name: {
      en: 'Portal Gate',
      es: 'Portal Dimensional',
      de: 'Portaltor',
      fr: 'Portail dimensionnel',
      zh: '传送门',
      jp: '次元門',
    },
    desc: {
      en: 'Standing vertical arcane vortex disc with glowing sigil rim and drifting motes.',
      es: 'Disco vórtice arcano vertical con borde de sigilos y motas flotantes.',
      de: 'Stehende arkane Wirbelscheibe mit leuchtendem Siegelrand und Lichtfunken.',
      fr: 'Disque vortex arcanique vertical, anneau de sceaux et particules dérivantes.',
      zh: '竖立于地格之上的奥术漩涡光盘、符文外环与漂浮微粒。',
      jp: '直立する秘術の渦円盤と光る紋章縁、漂う光の粒。',
    },
  },
  'spell.ritual-circle': {
    name: {
      en: 'Ritual Circle',
      es: 'Círculo Ritual',
      de: 'Ritualkreis',
      fr: 'Cercle rituel',
      zh: '仪式法阵',
      jp: '儀式円陣',
    },
    desc: {
      en: 'Scene-scale concentric rotating SDF rune rings with slow pulses and upward motes.',
      es: 'Anillos rúnicos concéntricos a gran escala con pulsos lentos y motas ascendentes.',
      de: 'Großflächige konzentrische Runenringe mit ruhigen Pulsen und aufsteigenden Funken.',
      fr: 'Grands anneaux runiques concentriques rotatifs aux pulsations lentes.',
      zh: '场景尺度的同心旋转符文法阵、舒缓脉动与上升圣光微粒。',
      jp: '広域に展開する同心回転ルーン陣と緩やかな脈動・昇光粒。',
    },
  },
  'spell.poison-cloud': {
    name: {
      en: 'Poison Cloud',
      es: 'Nube Venenosa',
      de: 'Giftwolke',
      fr: 'Nuage empoisonné',
      zh: '毒云术',
      jp: '毒の霧',
    },
    desc: {
      en: 'Lingering rolling noxious fog volume with bubbling pockets and drifting spores.',
      es: 'Niebla tóxica espesa en movimiento lento con burbujas y esporas.',
      de: 'Träge wabernde Giftwolke mit blubbernden Taschen und treibenden Sporen.',
      fr: 'Volume de brouillard nocif rampant avec bulles et spores flottantes.',
      zh: '缓慢翻滚的压抑毒雾领域、冒泡毒囊与飘散孢子。',
      jp: '重く淀む毒霧の塊と泡立つ毒だまり、漂う胞子。',
    },
  },
  'spell.meteor': {
    name: {
      en: 'Meteor',
      es: 'Meteoro',
      de: 'Meteor',
      fr: 'Météore',
      zh: '流星坠落',
      jp: '流星',
    },
    desc: {
      en: 'High-arcing skyfall molten meteor with blazing trail and target telegraph.',
      es: 'Meteoro fundido en caída celeste con gran estela ardiente y marca de impacto.',
      de: 'Vom Himmel stürzender glühender Meteor mit langem Feuerschweif.',
      fr: 'Météore en fusion tombant du ciel avec longue traînée flamboyante.',
      zh: '自高空坠落的熔岩流星、炽烈长尾与地面预警符环。',
      jp: '天から降り注ぐ灼熱の流星と長い炎尾、着弾予兆。',
    },
  },
  'spell.meteor.impact': {
    name: {
      en: 'Meteor Impact',
      es: 'Impacto de Meteoro',
      de: 'Meteoreinschlag',
      fr: 'Impact de météore',
      zh: '流星撞击',
      jp: '流星・衝突',
    },
    desc: {
      en: 'Massive fire impact dome, shockwave crater ring, molten debris sparks, and ash plume.',
      es: 'Gran cúpula ígnea de impacto, onda expansiva, escombros y columna de ceniza.',
      de: 'Gewaltige Explosionskuppel, Druckwelle, glühende Trümmer und Aschesäule.',
      fr: 'Immense dôme de feu, onde de choc, débris brûlants et panache de cendre.',
      zh: '宏大的烈焰冲击穹顶、陨坑冲击环、炽热碎屑与冲天烟柱。',
      jp: '巨大な炎殻と衝撃波、飛び散る灼熱片、立ち昇る灰柱。',
    },
  },
  'spell.veil': {
    name: {
      en: 'Spectral Veil',
      es: 'Velo Espectral',
      de: 'Geisterschleier',
      fr: 'Voile spectral',
      zh: '灵光薄纱',
      jp: '霊光のベール',
    },
    desc: {
      en: 'Subtle persistent token aura with edge shimmer, faint wisps, and soft footprint ring.',
      es: 'Aura persistente sutil con brillo en el borde, motas tenues y anillo suave.',
      de: 'Dezente Token-Aura mit Randschimmer, feinen Funken und weichem Fußring.',
      fr: 'Aura de pion discrète avec miroitement, fines volutes et anneau doux.',
      zh: '克制柔和的持续棋子光环，带有边缘微光、轻纱微粒与足下光环。',
      jp: '控えめな縁の揺らぎと淡い光の粒、柔らかな足元輪。',
    },
  },
  'prop.brazier': {
    name: {
      en: 'Iron Brazier',
      es: 'Brasero de Hierro',
      de: 'Eisenkohlenbecken',
      fr: 'Brasero de fer',
      zh: '铁制火盆',
      jp: '鉄の篝火鉢',
    },
    desc: {
      en: 'Stone-and-iron brazier bowl with multi-tongue procedural flame, embers, and thin smoke.',
      es: 'Brasero de piedra y hierro con llamas vivas, halo cálido, brasas y humo fino.',
      de: 'Stein- und Eisenbecken mit züngelnder Flamme, warmem Schein und Funken.',
      fr: 'Brasero de pierre et de fer aux flammes dansantes, braises et fine fumée.',
      zh: '石座铁盆配多舌程序火焰、温暖光晕、升腾余烬与轻烟。',
      jp: '石と鉄の鉢に揺らめく多層の炎、温かな光輪、火の粉と細煙。',
    },
  },
  'prop.campfire': {
    name: {
      en: 'Campfire Ring',
      es: 'Fogata de Campamento',
      de: 'Lagerfeuer',
      fr: 'Feu de camp',
      zh: '营地篝火',
      jp: '焚き火',
    },
    desc: {
      en: 'Stone ring and crossed logs with broad calm flames, hearth glow, embers, and smoke.',
      es: 'Anillo de piedras y troncos cruzados con fuego amplio, brasas y humo tranquilo.',
      de: 'Steinring mit gekreuzten Holzscheiten, ruhigem Feuer, Glut und Rauch.',
      fr: 'Cercle de pierres et bûches croisées avec flammes calmes, braises et fumée.',
      zh: '石圈与交叉木柴上的宽阔舒缓篝火、余烬与慢烟。',
      jp: '石囲いと組木に灯る穏やかな焚き火、火の粉と煙。',
    },
  },
  'prop.torch-sconce': {
    name: {
      en: 'Torch Sconce',
      es: 'Antorcha de Pared',
      de: 'Wandfackel',
      fr: 'Torche murale',
      zh: '壁挂火把',
      jp: '壁掛け松明',
    },
    desc: {
      en: 'Iron sconce fixture with brisk flame tongue, warm halo, and occasional sparks.',
      es: 'Soporte de hierro con llama viva, halo cálido y chispas ocasionales.',
      de: 'Eiserne Wandhalterung mit flinker Flamme, warmem Schein und Funken.',
      fr: 'Applique de fer avec flamme vive, halo chaleureux et quelques étincelles.',
      zh: '锻铁壁托上的灵动火舌、暖光晕与偶发火星。',
      jp: '鉄製燭台に揺れる鋭い炎と温かな光輪、わずかな火花。',
    },
  },
  'prop.hanging-lantern': {
    name: {
      en: 'Hanging Lantern',
      es: 'Farol Colgante',
      de: 'Hängelaterne',
      fr: 'Lanterne suspendue',
      zh: '悬吊提灯',
      jp: '吊りランタン',
    },
    desc: {
      en: 'Hanging iron lantern cage with calm warm pulse and drifting dust motes.',
      es: 'Farol colgante de hierro con pulso cálido sereno y motas flotantes.',
      de: 'Hängende Eisenlaterne mit ruhigem warmem Puls und schwebenden Staubfunken.',
      fr: 'Lanterne de fer suspendue à la lueur calme et aux poussières flottantes.',
      zh: '悬铁灯笼配温和呼吸的琥珀灯芯与静谧微尘。',
      jp: '穏やかに脈打つ暖かな灯芯と漂う塵を宿す吊りランタン。',
    },
  },
  'prop.forge': {
    name: {
      en: 'Smithy Forge',
      es: 'Fragua de Herrero',
      de: 'Schmiedeesse',
      fr: 'Forge',
      zh: '铁匠熔炉',
      jp: '鍛冶炉',
    },
    desc: {
      en: 'Stone hearth coal bed with glowing cracks, brisk rising sparks, and flue smoke.',
      es: 'Hogar de piedra con brasas agrietadas, chispas vivas y humo de chimenea.',
      de: 'Steinesse mit glühendem Kohlenbett, aufsteigenden Funken und dünnem Rauch.',
      fr: 'Âtre de pierre aux braises fissurées, étincelles vives et fine fumée.',
      zh: '石砌炉膛与龟裂炽炭、活跃火花及袅袅炉烟。',
      jp: '赤熱する炭床と立ち上る火花、細い煙を上げる鍛冶炉。',
    },
  },
  'prop.chimney-smoke': {
    name: {
      en: 'Chimney Smoke',
      es: 'Humo de Chimenea',
      de: 'Schornsteinrauch',
      fr: 'Fumée de cheminée',
      zh: '烟囱炊烟',
      jp: '煙突の煙',
    },
    desc: {
      en: 'Stone chimney vent emitting a curling wind-drifted smoke plume with no flame.',
      es: 'Chimenea de piedra con penacho de humo rizado arrastrado por el viento.',
      de: 'Steinschlot mit gekräuselter, vom Wind getragener Rauchfahne ohne Flamme.',
      fr: 'Conduit de pierre laissant échapper un panache de fumée porté par le vent.',
      zh: '石砌烟囱口随风盘旋飘散的纯烟羽。',
      jp: '炎を伴わず風になびく石煙突の煙柱。',
    },
  },
  'prop.crystal-cluster': {
    name: {
      en: 'Crystal Cluster',
      es: 'Cúmulo de Cristales',
      de: 'Kristallgruppe',
      fr: 'Amas cristallin',
      zh: '奥术晶簇',
      jp: '秘術の結晶群',
    },
    desc: {
      en: 'Low-poly crystal cluster with luminous inner veins, arcane halo, and orbiting motes.',
      es: 'Cristales facetados con vetas luminosas, halo arcano y motas en órbita.',
      de: 'Facettierte Kristalle mit leuchtenden Adern, arkanem Schein und kreisenden Funken.',
      fr: 'Cristaux facettés aux veines lumineuses, halo arcanique et particules en orbite.',
      zh: '多面水晶簇配发光晶脉、脉动奥术光晕与环绕微粒。',
      jp: '光を宿す多面結晶群と脈打つ秘術光輪、周回する光の粒。',
    },
  },
  'prop.ward-obelisk': {
    name: {
      en: 'Ward Obelisk',
      es: 'Obelisco de Guarda',
      de: 'Schutzobelisk',
      fr: 'Obélisque de garde',
      zh: '结界方尖碑',
      jp: '結界のオベリスク',
    },
    desc: {
      en: 'Standing carved obelisk with rotating ground sigil ring and vertical force veins.',
      es: 'Obelisco tallado con sigilo giratorio en el suelo y vetas verticales de fuerza.',
      de: 'Stehender gemeißelter Obelisk mit rotierendem Siegelring und vertikalen Kraftadern.',
      fr: 'Obélisque sculpté doté d’un sceau rotatif au sol et de veines de force verticales.',
      zh: '雕刻方尖碑配旋转地面符环与竖向力场光脉。',
      jp: '回転する足元の紋章環と垂直の力場脈を宿すオベリスク。',
    },
  },
  'prop.portal-arch': {
    name: {
      en: 'Portal Archway',
      es: 'Arco de Portal',
      de: 'Portalbogen',
      fr: 'Arche de portail',
      zh: '传送门石拱',
      jp: '転送の石門',
    },
    desc: {
      en: 'Monumental stone archway framing a layered vortex disc, rim arcs, and threshold glow.',
      es: 'Arco de piedra monumental con vórtice en capas, arcos en el borde y luz en el umbral.',
      de: 'Monumentaler Steinbogen mit geschichtetem Wirbel, Randbögen und Schwellenglanz.',
      fr: 'Arche de pierre monumentale encadrant un vortex stratifié et un seuil lumineux.',
      zh: '宏伟雕石门拱内嵌多层漩涡光盘、边缘弧光与门槛能量。',
      jp: '幾重もの渦円盤と縁の弧光を収める重厚な石の門。',
    },
  },
  'prop.shrine-radiance': {
    name: {
      en: 'Shrine of Radiance',
      es: 'Santuario de Resplandor',
      de: 'Schrein des Glanzes',
      fr: 'Sanctuaire radieux',
      zh: '圣辉祭坛',
      jp: '輝きの祠',
    },
    desc: {
      en: 'Tiered stone shrine with soft golden light shaft, halo ring, and cyclic rising motes.',
      es: 'Altar escalonado de piedra con haz dorado suave, anillo y motas ascendentes.',
      de: 'Gestufter Steinschrein mit sanftem goldenem Lichtstrahl und langsam steigenden Funken.',
      fr: 'Autel de pierre à degrés baigné d’un faisceau doré et de poussières ascendantes.',
      zh: '阶梯石祭坛配柔和金光柱、光环与呼吸般升腾的圣辉微粒。',
      jp: '柔らかな黄金の光柱と光輪、緩やかに昇る光の粒を宿す石の祠。',
    },
  },
  'spell.lightning-ray': {
    name: {
      en: 'Arc Lightning Ray',
      es: 'Rayo de Arco Eléctrico',
      de: 'Lichtbogen-Blitzstrahl',
      fr: 'Rayon d’arc électrique',
      zh: '电弧闪电射线',
      jp: 'アーク・ライトニングレイ',
    },
    desc: {
      en: 'Sustained high-voltage plasma ray braided with helical lightning arcs, cathode flare, and ionization sparks.',
      es: 'Rayo sostenido de plasma de alto voltaje trenzado con arcos helicoidales y chispas de ionización.',
      de: 'Anhaltender Hochspannungs-Plasmastrahl mit spiralförmigen Lichtbögen und Ionisationsfunken.',
      fr: 'Rayon de plasma haute tension tressé d’arcs hélicoïdaux et d’étincelles d’ionisation.',
      zh: '持续高压等离子闪电光束，缠绕双螺旋电弧、阴极辉光与剧烈电离火花。',
      jp: '螺旋状の電弧と電離火花を纏う高電圧プラズマ光線。',
    },
  },
  'prop.tesla-coil': {
    name: {
      en: 'Arcane Tesla Coil',
      es: 'Bobina Tesla Arcana',
      de: 'Arkane Teslaspule',
      fr: 'Bobine Tesla arcanique',
      zh: '奥术特斯拉线圈',
      jp: '秘術のテスラコイル',
    },
    desc: {
      en: 'Copper-wound Gothic resonator tower firing live fractal lightning arcs down to three radial grounding pylons.',
      es: 'Torre resonadora de cobre con corona toroidal que dispara arcos fractales a tres pilones radiales.',
      de: 'Kupfergewickelter Resonatorturm mit Toruskrone und drei dauerhaften Fraktal-Lichtbögen zu Erdungspylonen.',
      fr: 'Tour résonatrice en cuivre déchargeant trois arcs fractals en continu vers ses pylônes de mise à la terre.',
      zh: '铜绕哥特式共振塔与环形放电冠，持续向三座辐射接地塔发射分形电弧。',
      jp: '銅巻きの共鳴塔と円環電極から3基の接地塔へ稲妻を放ち続けるテスラコイル。',
    },
  },
};

function selectTemplate(recipe: IVfxRecipe): IEntryTemplate {
  if (recipe.delivery === EVfxDeliveryKind.Projectile) return TEMPLATE_PROJECTILE;
  if (recipe.delivery === EVfxDeliveryKind.Beam) return TEMPLATE_BEAM;
  if (recipe.delivery === EVfxDeliveryKind.Decal || recipe.delivery === EVfxDeliveryKind.Ritual) {
    return TEMPLATE_DECAL;
  }
  if (recipe.delivery === EVfxDeliveryKind.Aura || recipe.delivery === EVfxDeliveryKind.Prop) {
    return TEMPLATE_AURA;
  }
  return TEMPLATE_BURST;
}

function buildEntryFromRecipe(recipe: IVfxRecipe): IVfxEntry {
  const tpl = selectTemplate(recipe);
  const localized = LOCALIZATIONS[recipe.id];
  const fallbackName: ILocalizedEntry = {
    en: recipe.name,
    es: recipe.name,
    de: recipe.name,
    fr: recipe.name,
    zh: recipe.name,
    jp: recipe.name,
  };
  const fallbackDesc: ILocalizedEntry = {
    en: recipe.summary,
    es: recipe.summary,
    de: recipe.summary,
    fr: recipe.summary,
    zh: recipe.summary,
    jp: recipe.summary,
  };

  let flags = tpl.flags;
  if (recipe.durationMs === 0) {
    flags |= EVfxEntryFlags.Loops;
  } else {
    flags &= ~EVfxEntryFlags.Loops;
  }
  if (recipe.delivery === EVfxDeliveryKind.Ritual) {
    flags |= EVfxEntryFlags.GmOnly | EVfxEntryFlags.GroundDecal;
  }
  if (recipe.id === 'spell.portal-gate' || recipe.id === 'prop.portal-arch') {
    flags |= EVfxEntryFlags.CrossesBoards;
  }
  if (recipe.footprintRadius >= 1.5 && recipe.delivery !== EVfxDeliveryKind.Projectile) {
    flags |= EVfxEntryFlags.FitsFootprint;
  }

  let flagsExtra = EVfxFlagsExtra.None;
  if (recipe.anchor === EVfxAnchorKind.Between) {
    flagsExtra |= EVfxFlagsExtra.RequiresTarget;
  }
  if (recipe.impactRecipeId.length > 0) {
    flagsExtra |= EVfxFlagsExtra.HasImpactHandoff;
  }
  if (recipe.id === 'spell.aegis' || recipe.id === 'spell.veil') {
    flagsExtra |= EVfxFlagsExtra.PersistentTokenLayer;
  }
  if (recipe.category === EVfxRecipeCategory.Prop) {
    flagsExtra |= EVfxFlagsExtra.AmbientProp;
  }
  if (recipe.id === 'spell.cone-of-cold' || recipe.id === 'spell.acid-breath') {
    flagsExtra |= EVfxFlagsExtra.BreathWeapon;
  }

  return {
    _kind: 'vfx',
    slug: recipe.slug,
    name: localized ? localized.name : fallbackName,
    desc: localized ? localized.desc : fallbackDesc,
    type: tpl.type,
    flags_family: recipe.family,
    flags,
    flags_extra: flagsExtra,
    flags_visibility: 0,
    flags_rarity: 0,
    flags_genre: 0,
    contents: [
      {
        kind: EVfxContentKind.CueNotes,
        text: `Original procedural TSL recipe (${recipe.id}, peak ${recipe.peakDraws} draws) authored for pack '${FOUNDRY_PACK_ID}'.`,
      },
    ],
    pack: FOUNDRY_PACK_ID,
    effect: recipe.id,
    anchor: recipe.anchor,
    style: createDefaultStyle(),
    durationMs: recipe.durationMs,
    load: recipe.durationMs === 0 ? EVfxLoadPolicy.OnDemand : tpl.load,
    preload: recipe.durationMs === 0 ? EBoardPreloadFlags.Cinematic : tpl.preload,
    cost: recipe.cost,
    priority: recipe.priority,
    cooldownMs: recipe.cooldownMs,
    soundSlug: '',
  };
}

/**
 * All 35 ORC-compatible IVfxEntry definitions produced by this package,
 * namespaced under `fx.<recipe-id>` with `pack: 'orc-foundry'`.
 */
export const FOUNDRY_ENTRIES: readonly IVfxEntry[] = FOUNDRY_RECIPES.map(buildEntryFromRecipe);

export function getFamilyLabel(family: EVfxFamilyFlags): string {
  switch (family) {
    case EVfxFamilyFlags.Arcane:
      return 'Arcane';
    case EVfxFamilyFlags.Fire:
      return 'Fire';
    case EVfxFamilyFlags.Frost:
      return 'Frost';
    case EVfxFamilyFlags.Storm:
      return 'Storm';
    case EVfxFamilyFlags.Nature:
      return 'Nature';
    case EVfxFamilyFlags.Light:
      return 'Light';
    case EVfxFamilyFlags.Shadow:
      return 'Shadow';
    case EVfxFamilyFlags.Physical:
      return 'Physical';
    case EVfxFamilyFlags.Interface:
      return 'Interface';
    default:
      return 'None';
  }
}
