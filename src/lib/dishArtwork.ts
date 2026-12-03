import type { MenuCategory, MenuItem } from '../types.ts';

export const DISH_PHOTO_ASSETS = {
  greenSalad: '/src/assets/images/classic_green_salad_1796200423277.jpg',
  soup: '/src/assets/images/tomato_manchow_soup_1796200425067.jpg',
  papadRaita: '/src/assets/images/masala_papad_raita_1796200427515.jpg',
  naanBreads: '/src/assets/images/garlic_naan_breads_1796200424597.jpg',
  dalPalak: '/src/assets/images/dal_makhani_palak_1796200425102.jpg',
  oreoShake: '/src/assets/images/oreo_chocolate_shake_1796200425549.jpg',
  paneerTikka: '/src/assets/images/dish_paneer_tikka_1796136319798.jpg',
  creamyPasta: '/src/assets/images/dish_mushroom_risotto_1796136319300.jpg',
  goldenDrink: '/src/assets/images/drink_saffron_brew_1796136320471.jpg',
  coolerDrink: '/src/assets/images/drink_botanical_cooler_1796136321118.jpg',
  pistachioDessert: '/src/assets/images/dessert_pistachio_tiramisu_1796136321014.jpg',
  gulabIcecream: '/src/assets/images/dessert_gulab_brownie_1796144984194.jpg',
  paneerCurry: '/src/assets/images/food_paneer_curry_1796144981672.jpg',
  chineseNoodles: '/src/assets/images/food_chinese_noodles_1796144983180.jpg',
  dosaPlatter: '/src/assets/images/food_south_indian_dosa_1796144983284.jpg',
  biryaniHandi: '/src/assets/images/food_biryani_pulao_1796144984395.jpg',
  sizzlerPlatter: '/src/assets/images/food_sizzler_platter_1796144983925.jpg',
} as const;

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Resolves the most dish-authentic classic food photograph for any menu item
 * across all 215 items and any newly added manager dishes.
 */
export function resolveDishPhotoUrl(
  item: Pick<MenuItem, 'id' | 'name' | 'category' | 'subcategory' | 'imageUrl'>
): string {
  const n = item.name.toLowerCase();
  const s = item.subcategory.toLowerCase();

  if (item.category === 'Drinks') {
    if (
      n.includes('oreo') ||
      n.includes('chocolate') ||
      n.includes('kit kat') ||
      n.includes('5 star') ||
      n.includes('brownie')
    ) {
      return DISH_PHOTO_ASSETS.oreoShake;
    }
    if (
      n.includes('mineral') ||
      n.includes('lime') ||
      n.includes('jal jeera') ||
      n.includes('mojito') ||
      n.includes('blue') ||
      n.includes('grape')
    ) {
      return DISH_PHOTO_ASSETS.coolerDrink;
    }
    return DISH_PHOTO_ASSETS.goldenDrink;
  }

  if (item.category === 'Desserts') {
    if (
      n.includes('gulab') ||
      n.includes('ras gulla') ||
      n.includes('vanilla icecream') ||
      n.includes('brownie icecream')
    ) {
      return DISH_PHOTO_ASSETS.gulabIcecream;
    }
    return DISH_PHOTO_ASSETS.pistachioDessert;
  }

  if (s === 'salad') {
    return DISH_PHOTO_ASSETS.greenSalad;
  }
  if (s === 'papad') {
    return DISH_PHOTO_ASSETS.papadRaita;
  }
  if (s === 'raita') {
    return n.includes('butter milk') || n.includes('pineapple')
      ? DISH_PHOTO_ASSETS.biryaniHandi
      : DISH_PHOTO_ASSETS.papadRaita;
  }
  if (s === 'soup') {
    return n.includes('palak') ? DISH_PHOTO_ASSETS.dalPalak : DISH_PHOTO_ASSETS.soup;
  }
  if (s === 'tandoor starter') {
    return DISH_PHOTO_ASSETS.paneerTikka;
  }
  if (s === 'chinese') {
    if (n.includes('fried rice')) {
      return DISH_PHOTO_ASSETS.biryaniHandi;
    }
    if (n.includes('paneer chilli')) {
      return DISH_PHOTO_ASSETS.paneerTikka;
    }
    return DISH_PHOTO_ASSETS.chineseNoodles;
  }
  if (s === 'sizzler') {
    return DISH_PHOTO_ASSETS.sizzlerPlatter;
  }
  if (s === 'pasta' || s === 'corn') {
    if (n.includes('red sauce') || n.includes('mix sauce')) {
      return DISH_PHOTO_ASSETS.soup;
    }
    if (n.includes('chinese pasta')) {
      return DISH_PHOTO_ASSETS.chineseNoodles;
    }
    return DISH_PHOTO_ASSETS.creamyPasta;
  }
  if (s === 'palak sabji' || s === 'dal') {
    return DISH_PHOTO_ASSETS.dalPalak;
  }
  if (s === 'indian bread' || s === 'chapati') {
    if (n.includes('butter naan') || n.includes('plain naan') || n.includes('butter kulcha')) {
      return DISH_PHOTO_ASSETS.paneerCurry;
    }
    return DISH_PHOTO_ASSETS.naanBreads;
  }
  if (s === 'rice' || s === 'pulao' || s === 'biryani') {
    return DISH_PHOTO_ASSETS.biryaniHandi;
  }
  if (s === 'south indian') {
    return DISH_PHOTO_ASSETS.dosaPlatter;
  }
  if (s === 'vegetable') {
    if (n.includes('mashroom') || n.includes('mushroom')) {
      return DISH_PHOTO_ASSETS.creamyPasta;
    }
    if (n.includes('hara masala') || n.includes('hyderabadi')) {
      return DISH_PHOTO_ASSETS.dalPalak;
    }
    return DISH_PHOTO_ASSETS.paneerCurry;
  }
  if (s === 'paneer sabji') {
    if (n.includes('tikka masala')) {
      return DISH_PHOTO_ASSETS.paneerTikka;
    }
    if (n.includes('handi') || n.includes('angara')) {
      return DISH_PHOTO_ASSETS.dalPalak;
    }
    return DISH_PHOTO_ASSETS.paneerCurry;
  }

  return DISH_PHOTO_ASSETS.paneerCurry;
}

const GENERAL_PHOTO_FRAMINGS = [
  'object-center scale-100 contrast-[1.02]',
  'object-[44%_50%] scale-105 saturate-[1.06]',
  'object-[56%_46%] scale-110 brightness-[1.03] contrast-[1.02]',
  'object-[48%_56%] scale-[1.15] contrast-[1.04]',
  'object-[52%_42%] scale-[1.08] saturate-[0.95] contrast-[1.05]',
  'object-[40%_54%] scale-[1.18] saturate-[1.08]',
  'object-[60%_52%] scale-[1.12] brightness-[1.02]',
  'object-[50%_38%] scale-[1.22] contrast-[1.03]',
] as const;

export interface DishPhotoPresentation {
  src: string;
  className: string;
}

/**
 * Returns a real classic food photograph URL and static Tailwind framing classes
 * tailored to each dish so every item gets an accurate culinary focus without cloned tiles.
 */
export function getDishPhotoPresentation(
  item: Pick<MenuItem, 'id' | 'name' | 'category' | 'subcategory' | 'imageUrl'>
): DishPhotoPresentation {
  const src = item.imageUrl || resolveDishPhotoUrl(item);
  const n = item.name.toLowerCase();
  const s = item.subcategory.toLowerCase();
  const h = hashStr(`${item.id}:${item.name}`);

  if (s === 'salad') {
    if (n.includes('khira')) {
      return { src, className: 'object-[54%_78%] scale-[1.85] contrast-[1.04] saturate-[1.06]' };
    }
    if (n.includes('tomato')) {
      return { src, className: 'object-[85%_58%] scale-[1.85] contrast-[1.04] saturate-[1.08]' };
    }
    return { src, className: 'object-[50%_52%] scale-100 contrast-[1.02]' };
  }

  if (s === 'papad') {
    const papadCrops = [
      'object-[28%_56%] scale-[1.42] contrast-[1.04]',
      'object-[34%_48%] scale-[1.5] brightness-[1.03]',
      'object-[24%_62%] scale-[1.45] saturate-[1.06]',
      'object-[36%_54%] scale-[1.38] contrast-[1.05]',
      'object-[30%_50%] scale-[1.55] brightness-[1.02]',
    ];
    return { src, className: papadCrops[h % papadCrops.length] };
  }

  if (s === 'raita') {
    if (src === DISH_PHOTO_ASSETS.biryaniHandi) {
      return {
        src,
        className:
          h % 2 === 0
            ? 'object-[15%_68%] scale-[1.92] brightness-[1.04]'
            : 'object-[16%_70%] scale-[1.85] contrast-[1.05]',
      };
    }
    return {
      src,
      className:
        h % 2 === 0
          ? 'object-[86%_68%] scale-[1.68] contrast-[1.03]'
          : 'object-[84%_65%] scale-[1.78] brightness-[1.03]',
    };
  }

  if (s === 'palak sabji') {
    const palakCrops = [
      'object-[82%_52%] scale-[1.52] saturate-[1.08]',
      'object-[85%_55%] scale-[1.6] contrast-[1.04]',
      'object-[80%_48%] scale-[1.48] brightness-[1.03]',
    ];
    return { src, className: palakCrops[h % palakCrops.length] };
  }

  if (s === 'dal') {
    const dalCrops = [
      'object-[24%_58%] scale-[1.48] contrast-[1.04]',
      'object-[26%_54%] scale-[1.56] saturate-[1.06]',
      'object-[22%_60%] scale-[1.44] brightness-[1.02]',
    ];
    return { src, className: dalCrops[h % dalCrops.length] };
  }

  if (s === 'indian bread' || s === 'chapati') {
    if (src === DISH_PHOTO_ASSETS.paneerCurry) {
      return {
        src,
        className:
          h % 2 === 0
            ? 'object-[12%_66%] scale-[1.65] contrast-[1.03]'
            : 'object-[14%_62%] scale-[1.72] brightness-[1.03]',
      };
    }
    if (n.includes('roti') || n.includes('chapati')) {
      return {
        src,
        className:
          h % 2 === 0
            ? 'object-[78%_54%] scale-[1.6] contrast-[1.05]'
            : 'object-[75%_50%] scale-[1.68] saturate-[1.04]',
      };
    }
  }

  if (s === 'south indian' && (n.includes('idli') || n.includes('vada'))) {
    return {
      src,
      className:
        h % 2 === 0
          ? 'object-[26%_52%] scale-[1.75] contrast-[1.04]'
          : 'object-[30%_56%] scale-[1.68] saturate-[1.06]',
    };
  }

  if (n === 'vanilla icecream') {
    return { src, className: 'object-[76%_56%] scale-[1.85] brightness-[1.04]' };
  }

  if (n === 'gulab jamun' || n === 'ras gulla') {
    return {
      src,
      className:
        n === 'ras gulla'
          ? 'object-[38%_58%] scale-[1.48] brightness-[1.08] saturate-[0.88]'
          : 'object-[38%_58%] scale-[1.46] saturate-[1.06]',
    };
  }

  if (s === 'tandoor starter' && (n.includes('pudhina') || n.includes('hara'))) {
    return { src, className: 'object-[54%_38%] scale-[1.38] saturate-[1.08]' };
  }

  if (s === 'chinese' && (n.includes('manchurian dry') || n.includes('manchurian gravy'))) {
    return { src, className: 'object-[52%_40%] scale-[1.44] contrast-[1.05]' };
  }

  if (s === 'paneer sabji' || s === 'kofta' || s === 'sweet sabji' || s === 'vegetable') {
    if (src === DISH_PHOTO_ASSETS.paneerCurry) {
      const curryCrops = [
        'object-[66%_54%] scale-[1.32] saturate-[1.06]',
        'object-[62%_58%] scale-[1.4] contrast-[1.04]',
        'object-[68%_50%] scale-[1.28] brightness-[1.03]',
        'object-[64%_55%] scale-[1.46] saturate-[1.08]',
      ];
      return { src, className: curryCrops[h % curryCrops.length] };
    }
    if (src === DISH_PHOTO_ASSETS.dalPalak) {
      return {
        src,
        className:
          h % 2 === 0
            ? 'object-[82%_54%] scale-[1.48] contrast-[1.04]'
            : 'object-[26%_58%] scale-[1.46] saturate-[1.06]',
      };
    }
  }

  return {
    src,
    className: GENERAL_PHOTO_FRAMINGS[h % GENERAL_PHOTO_FRAMINGS.length],
  };
}

export function getDishArtworkUrl(
  item: Pick<MenuItem, 'id' | 'name' | 'category' | 'subcategory' | 'imageUrl'>
): string {
  return item.imageUrl || resolveDishPhotoUrl(item);
}

export function getDishFallbackSvgUrl(
  item: Pick<MenuItem, 'id' | 'name' | 'category' | 'subcategory'>
): string {
  const safeLabel = item.subcategory.replaceAll('&', '&amp;').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 132" width="300" height="132">
    <rect width="300" height="132" fill="#F5F3EC"/>
    <circle cx="150" cy="60" r="34" fill="#FFFFFF" stroke="#47725E" stroke-width="2"/>
    <text x="150" y="114" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="600" letter-spacing="1.2" fill="#718078">${safeLabel}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function getDishCategoryLabel(cat: MenuCategory): string {
  return cat;
}
