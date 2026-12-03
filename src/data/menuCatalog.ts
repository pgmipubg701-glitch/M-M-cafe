import type { DishBadge, MenuCategory, MenuItem } from '../types.ts';
import { resolveDishPhotoUrl } from '../lib/dishArtwork.ts';

type RawTuple = [
  id: number,
  category: MenuCategory,
  subcategory: string,
  name: string,
  priceInr: number,
  badge?: DishBadge | null,
  imageUrl?: string | null
];

const RAW_CATALOG: RawTuple[] = [
  // === CATEGORY: Drinks (26 items) ===
  // Subcategory: Appetizers/Drinks (5)
  [1, 'Drinks', 'Appetizers/Drinks', 'Mineral Water', 20],
  [2, 'Drinks', 'Appetizers/Drinks', 'Fresh Lime Soda', 40],
  [3, 'Drinks', 'Appetizers/Drinks', 'Fresh Lime Water', 30],
  [4, 'Drinks', 'Appetizers/Drinks', 'Jal Jeera Soda', 40],
  [5, 'Drinks', 'Appetizers/Drinks', 'Jal Jeera Water', 30],

  // Subcategory: Mocktails (5)
  [6, 'Drinks', 'Mocktails', 'Blue Heaven Mocktail', 95],
  [7, 'Drinks', 'Mocktails', 'Blueberry Mocktail', 110, 'Hot Sale'],
  [8, 'Drinks', 'Mocktails', 'Mint Mojito Mocktail', 95, null, '/src/assets/images/drink_botanical_cooler_1796136321118.jpg'],
  [9, 'Drinks', 'Mocktails', 'Kala Khatta Mocktail', 110, 'Hot Sale'],
  [10, 'Drinks', 'Mocktails', 'Rose Mocktail', 95],

  // Subcategory: Fresh Juices (6)
  [11, 'Drinks', 'Fresh Juices', 'Grape Juice', 119],
  [12, 'Drinks', 'Fresh Juices', 'Orange Juice', 90],
  [13, 'Drinks', 'Fresh Juices', 'Mosambi Juice', 70],
  [14, 'Drinks', 'Fresh Juices', 'Pineapple Juice', 70],
  [15, 'Drinks', 'Fresh Juices', 'Apple Juice', 120],
  [16, 'Drinks', 'Fresh Juices', 'Cocktail Juice', 120],

  // Subcategory: Shakes (10)
  [17, 'Drinks', 'Shakes', 'Vanilla Shake', 100],
  [18, 'Drinks', 'Shakes', 'Chocolate Shake', 80],
  [19, 'Drinks', 'Shakes', 'Oreo Shake', 110, 'Hot Sale'],
  [20, 'Drinks', 'Shakes', '5 Star Shake', 120],
  [21, 'Drinks', 'Shakes', 'Kit Kat Shake', 120],
  [22, 'Drinks', 'Shakes', 'Brownie Shake', 130],
  [23, 'Drinks', 'Shakes', 'Mango Shake', 110, 'Hot Sale', '/src/assets/images/drink_saffron_brew_1796136320471.jpg'],
  [24, 'Drinks', 'Shakes', 'Strawberry Shake', 110],
  [25, 'Drinks', 'Shakes', 'Oreo Kit Kat Jumbo Shake', 170, 'Hot Sale'],
  [26, 'Drinks', 'Shakes', 'Oreo 5 Star Shake', 170],

  // === CATEGORY: Desserts (15 items) ===
  // Subcategory: Indian Sweets (5)
  [27, 'Desserts', 'Indian Sweets', 'Gulab Jamun', 90],
  [28, 'Desserts', 'Indian Sweets', 'Gulab Jamun with Icecream', 125, null, '/src/assets/images/dessert_gulab_brownie_1796144984194.jpg'],
  [29, 'Desserts', 'Indian Sweets', 'Ras Gulla', 110],
  [30, 'Desserts', 'Indian Sweets', 'Mung Halwa', 120],
  [31, 'Desserts', 'Indian Sweets', 'Gajar Halwa (seasonal)', 120, 'Seasonal'],

  // Subcategory: Brownie (4)
  [32, 'Desserts', 'Brownie', 'Classic Brownie', 90],
  [33, 'Desserts', 'Brownie', 'Crinkle Top Brownie', 130],
  [34, 'Desserts', 'Brownie', 'Sizzling Brownie Volcano', 169, 'Must Try'],
  [35, 'Desserts', 'Brownie', 'Sizzling with Brownie Icecream', 199],

  // Subcategory: Icecream (6)
  [36, 'Desserts', 'Icecream', 'Rajbhog Icecream', 70, null, '/src/assets/images/dessert_pistachio_tiramisu_1796136321014.jpg'],
  [37, 'Desserts', 'Icecream', 'American Nuts Icecream', 70, 'Hot Sale'],
  [38, 'Desserts', 'Icecream', 'Kesar Pista Icecream', 65],
  [39, 'Desserts', 'Icecream', 'Butter Scotch Icecream', 60],
  [40, 'Desserts', 'Icecream', 'Chocolate Icecream', 55, 'Hot Sale'],
  [41, 'Desserts', 'Icecream', 'Vanilla Icecream', 55],

  // === CATEGORY: Food (174 items) ===
  // Subcategory: Salad (3)
  [42, 'Food', 'Salad', 'Green Salad', 80, null, '/src/assets/images/classic_green_salad_1796200423277.jpg'],
  [43, 'Food', 'Salad', 'Khira Salad', 80],
  [44, 'Food', 'Salad', 'Tomato Salad', 80],

  // Subcategory: Papad (5)
  [45, 'Food', 'Papad', 'Masala Papad', 38],
  [46, 'Food', 'Papad', 'Fried Papad', 30],
  [47, 'Food', 'Papad', 'Cheese Masala Papad', 50],
  [48, 'Food', 'Papad', 'Rosted Papad', 25],
  [49, 'Food', 'Papad', 'Rosted Cheese Masala Papad', 45],

  // Subcategory: Raita (5)
  [50, 'Food', 'Raita', 'Butter Milk', 30],
  [51, 'Food', 'Raita', 'Masala Butter Milk', 35],
  [52, 'Food', 'Raita', 'Pineapple Raita', 105],
  [53, 'Food', 'Raita', 'Bundi Raita', 90],
  [54, 'Food', 'Raita', 'Mix Fruit Raita', 100],

  // Subcategory: Soup (9)
  [55, 'Food', 'Soup', 'Tomato Soup', 110],
  [56, 'Food', 'Soup', 'Manchow Soup', 110],
  [57, 'Food', 'Soup', 'Hot & Sour Soup', 110],
  [58, 'Food', 'Soup', 'Sweet Corn Soup', 135],
  [59, 'Food', 'Soup', 'Sweet Corn Veg Soup', 135],
  [60, 'Food', 'Soup', 'Minestrone Soup', 130],
  [61, 'Food', 'Soup', 'Lemon Coriander Soup', 110],
  [62, 'Food', 'Soup', 'Palak Hot Garlic Soup', 110],
  [63, 'Food', 'Soup', 'Cream of Veg Soup', 135],

  // Subcategory: Tandoor Starter (5)
  [64, 'Food', 'Tandoor Starter', 'Paneer Tikka Dry', 220, null, '/src/assets/images/dish_paneer_tikka_1796136319798.jpg'],
  [65, 'Food', 'Tandoor Starter', 'Lasaniya Tikka Dry', 220],
  [66, 'Food', 'Tandoor Starter', 'Pudhina Tikka Dry', 220],
  [67, 'Food', 'Tandoor Starter', 'Hara Bhara Kabab', 155],
  [68, 'Food', 'Tandoor Starter', 'Raja Kabab', 160],

  // Subcategory: Chinese (18)
  [69, 'Food', 'Chinese', 'Manchurian Fried Rice', 170],
  [70, 'Food', 'Chinese', 'Singapuri Fried Rice', 170],
  [71, 'Food', 'Chinese', 'Noodles', 160],
  [72, 'Food', 'Chinese', 'Hakka Noodles', 170, null, '/src/assets/images/food_chinese_noodles_1796144983180.jpg'],
  [73, 'Food', 'Chinese', 'Manchurian Noodles', 170],
  [74, 'Food', 'Chinese', 'Schezwan Noodles', 170],
  [75, 'Food', 'Chinese', 'Chilli Garlic Noodles', 170],
  [76, 'Food', 'Chinese', 'Potato Chilli Dry', 170],
  [77, 'Food', 'Chinese', 'Honey Chilli Potato', 180],
  [78, 'Food', 'Chinese', 'Manchurian Dry', 160],
  [79, 'Food', 'Chinese', 'Manchurian Gravy', 160],
  [80, 'Food', 'Chinese', 'Veg Spring Roll', 190],
  [81, 'Food', 'Chinese', 'Paneer Chilli Dry', 210],
  [82, 'Food', 'Chinese', 'Paneer Chilli Gravy', 210],
  [83, 'Food', 'Chinese', 'Paneer Manchurian Dry', 210],
  [84, 'Food', 'Chinese', 'Paneer Manchurian Gravy', 210],
  [85, 'Food', 'Chinese', 'Veg Fried Rice', 160],
  [86, 'Food', 'Chinese', 'Schezwan Fried Rice', 170],

  // Subcategory: Sizzler (5)
  [87, 'Food', 'Sizzler', 'M&M Special Sizzler', 350],
  [88, 'Food', 'Sizzler', 'Paneer Stick Sizzler', 340],
  [89, 'Food', 'Sizzler', 'Paneer Shaslik Sizzler', 330, null, '/src/assets/images/food_sizzler_platter_1796144983925.jpg'],
  [90, 'Food', 'Sizzler', 'Veg Grill Sizzler', 280],
  [91, 'Food', 'Sizzler', 'Chinese Sizzler', 290],

  // Subcategory: Pasta (10)
  [92, 'Food', 'Pasta', 'White Sauce Pasta', 199, null, '/src/assets/images/dish_mushroom_risotto_1796136319300.jpg'],
  [93, 'Food', 'Pasta', 'Baked Macaroni Pineapple', 209],
  [94, 'Food', 'Pasta', 'Baked Macaroni', 199],
  [95, 'Food', 'Pasta', 'Baked Spaghetti Pineapple', 209],
  [96, 'Food', 'Pasta', 'Baked Spaghetti', 199],
  [97, 'Food', 'Pasta', 'Red Sauce Pasta', 199],
  [98, 'Food', 'Pasta', 'Mix Sauce Pasta', 209],
  [99, 'Food', 'Pasta', 'Chinese Pasta', 199],
  [100, 'Food', 'Pasta', 'Baked Veg Pineapple', 209],
  [101, 'Food', 'Pasta', 'Baked Veg', 199],

  // Subcategory: Corn (3)
  [102, 'Food', 'Corn', 'Crispy Corn', 180],
  [103, 'Food', 'Corn', 'Butter Sweet Corn', 170],
  [104, 'Food', 'Corn', 'Cheese Butter Sweet Corn', 200],

  // Subcategory: Paneer Sabji (18)
  [105, 'Food', 'Paneer Sabji', 'Kaju Paneer Masala', 270],
  [106, 'Food', 'Paneer Sabji', 'Kaju Butter Masala', 260],
  [107, 'Food', 'Paneer Sabji', 'Kaju Masala', 230],
  [108, 'Food', 'Paneer Sabji', 'Kaju Curry', 230],
  [109, 'Food', 'Paneer Sabji', 'Cheese Butter Masala', 250],
  [110, 'Food', 'Paneer Sabji', 'Paneer Pasanda', 240],
  [111, 'Food', 'Paneer Sabji', 'Paneer Patiyala', 240],
  [112, 'Food', 'Paneer Sabji', 'Paneer Lawaabdar', 230],
  [113, 'Food', 'Paneer Sabji', 'Paneer Bhurji', 250],
  [114, 'Food', 'Paneer Sabji', 'Paneer Rajwadi', 240],
  [115, 'Food', 'Paneer Sabji', 'Cheese Angara', 260],
  [116, 'Food', 'Paneer Sabji', 'Paneer Angara', 250],
  [117, 'Food', 'Paneer Sabji', 'Paneer Toofani', 240],
  [118, 'Food', 'Paneer Sabji', 'Paneer Kolhapuri', 240],
  [119, 'Food', 'Paneer Sabji', 'Paneer Handi', 230],
  [120, 'Food', 'Paneer Sabji', 'Paneer Kadai', 230],
  [121, 'Food', 'Paneer Sabji', 'Paneer Butter Masala', 240, null, '/src/assets/images/food_paneer_curry_1796144981672.jpg'],
  [122, 'Food', 'Paneer Sabji', 'Paneer Tikka Masala', 230],

  // Subcategory: Vegetable (20)
  [123, 'Food', 'Vegetable', 'Aloo Gobhi Dry', 140],
  [124, 'Food', 'Vegetable', 'Bhindi Masala', 130],
  [125, 'Food', 'Vegetable', 'Bhindi Fry', 140],
  [126, 'Food', 'Vegetable', 'Mashroom Masala', 200],
  [127, 'Food', 'Vegetable', 'Mashroom Mattar Masala', 200],
  [128, 'Food', 'Vegetable', 'Baby Corn Masala', 200],
  [129, 'Food', 'Vegetable', 'Punjabi Dam Aloo', 170],
  [130, 'Food', 'Vegetable', 'Kashmiri Dam Aloo', 180],
  [131, 'Food', 'Vegetable', 'Veg Angara', 190],
  [132, 'Food', 'Vegetable', 'Mix Veg', 180],
  [133, 'Food', 'Vegetable', 'Veg Handi', 180],
  [134, 'Food', 'Vegetable', 'Veg Kadai', 180],
  [135, 'Food', 'Vegetable', 'Veg Toofani', 190],
  [136, 'Food', 'Vegetable', 'Veg Kolhapuri', 180],
  [137, 'Food', 'Vegetable', 'Veg Hangama', 190],
  [138, 'Food', 'Vegetable', 'Veg Hara Masala', 180],
  [139, 'Food', 'Vegetable', 'Veg Hyderabadi', 180],
  [140, 'Food', 'Vegetable', 'Aloo Gobhi Masala', 170],
  [141, 'Food', 'Vegetable', 'Sev Tomato', 180],
  [142, 'Food', 'Vegetable', 'Chana Masala', 170],

  // Subcategory: Kofta (6)
  [143, 'Food', 'Kofta', 'Paneer Kofta', 180],
  [144, 'Food', 'Kofta', 'Veg Kofta', 170],
  [145, 'Food', 'Kofta', 'Kaju Kofta', 200],
  [146, 'Food', 'Kofta', 'Cheese Kofta', 200],
  [147, 'Food', 'Kofta', 'Nargis Kofta', 180],
  [148, 'Food', 'Kofta', 'Kashmiri Kofta', 180],

  // Subcategory: Palak Sabji (5)
  [149, 'Food', 'Palak Sabji', 'Palak Paneer', 200],
  [150, 'Food', 'Palak Sabji', 'Plain Palak', 150],
  [151, 'Food', 'Palak Sabji', 'Aloo Palak', 160],
  [152, 'Food', 'Palak Sabji', 'Palak Mattar', 160],
  [153, 'Food', 'Palak Sabji', 'Palak Corn Capsicum', 160],

  // Subcategory: Sweet Sabji (4)
  [154, 'Food', 'Sweet Sabji', 'Shahi Paneer', 240],
  [155, 'Food', 'Sweet Sabji', 'Paneer Shahi Korma', 240],
  [156, 'Food', 'Sweet Sabji', 'Khoya Kaju', 240],
  [157, 'Food', 'Sweet Sabji', 'Malai Kofta', 180],

  // Subcategory: Dal (5)
  [158, 'Food', 'Dal', 'Dal Fry', 130],
  [159, 'Food', 'Dal', 'Dal Tadaka', 140],
  [160, 'Food', 'Dal', 'Dal Fry Butter', 160],
  [161, 'Food', 'Dal', 'Dal Makhani', 180],
  [162, 'Food', 'Dal', 'Hari Mirch Dal Fry', 130],

  // Subcategory: Indian Bread (18)
  [163, 'Food', 'Indian Bread', 'Butter Roti', 21],
  [164, 'Food', 'Indian Bread', 'Plain Roti', 17],
  [165, 'Food', 'Indian Bread', 'Missi Roti', 40],
  [166, 'Food', 'Indian Bread', 'Butter Naan', 65],
  [167, 'Food', 'Indian Bread', 'Plain Naan', 60],
  [168, 'Food', 'Indian Bread', 'Cheese Naan', 95],
  [169, 'Food', 'Indian Bread', 'Garlic Naan', 80],
  [170, 'Food', 'Indian Bread', 'Cheese Garlic Naan', 110],
  [171, 'Food', 'Indian Bread', 'Cheese Chilli Garlic Naan', 110],
  [172, 'Food', 'Indian Bread', 'Butter Paratha', 45],
  [173, 'Food', 'Indian Bread', 'Plain Paratha', 40],
  [174, 'Food', 'Indian Bread', 'Laccha Paratha', 50],
  [175, 'Food', 'Indian Bread', 'Aloo Dahi Paratha', 120],
  [176, 'Food', 'Indian Bread', 'Cheese Dahi Paratha', 140],
  [177, 'Food', 'Indian Bread', 'Gobhi Dahi Paratha', 120],
  [178, 'Food', 'Indian Bread', 'Paneer Dahi Paratha', 140],
  [179, 'Food', 'Indian Bread', 'Plain Kulcha', 45],
  [180, 'Food', 'Indian Bread', 'Butter Kulcha', 50],

  // Subcategory: Chapati (3)
  [181, 'Food', 'Chapati', 'Plain Chapati', 17],
  [182, 'Food', 'Chapati', 'Butter Chapati', 19],
  [183, 'Food', 'Chapati', 'Tawa Paratha', 45],

  // Subcategory: Rice (4)
  [184, 'Food', 'Rice', 'Plain Rice', 130],
  [185, 'Food', 'Rice', 'Jeera Rice', 140],
  [186, 'Food', 'Rice', 'Steam Rice', 130],
  [187, 'Food', 'Rice', 'Butter Khichdi', 175],

  // Subcategory: Pulao (5)
  [188, 'Food', 'Pulao', 'Veg Pulao', 150],
  [189, 'Food', 'Pulao', 'Green Peas Pulao', 160],
  [190, 'Food', 'Pulao', 'Cheese Pulao', 180],
  [191, 'Food', 'Pulao', 'Paneer Pulao', 180],
  [192, 'Food', 'Pulao', 'Kashmiri Pulao', 180],

  // Subcategory: Biryani (4)
  [193, 'Food', 'Biryani', 'M&M Special Biryani', 220, null, '/src/assets/images/food_biryani_pulao_1796144984395.jpg'],
  [194, 'Food', 'Biryani', 'Hyderabadi Biryani', 190],
  [195, 'Food', 'Biryani', 'Veg Biryani', 190],
  [196, 'Food', 'Biryani', 'Dam Biryani', 190],

  // Subcategory: South Indian (19)
  [197, 'Food', 'South Indian', 'Masala Dosa', 130, null, '/src/assets/images/food_south_indian_dosa_1796144983284.jpg'],
  [198, 'Food', 'South Indian', 'Plain Dosa', 110],
  [199, 'Food', 'South Indian', 'Rawa Dosa', 145],
  [200, 'Food', 'South Indian', 'Plain Rawa Dosa', 135],
  [201, 'Food', 'South Indian', 'Cheese Masala Dosa', 165],
  [202, 'Food', 'South Indian', 'Cheese Dosa', 155],
  [203, 'Food', 'South Indian', 'Veg Cheese Dosa', 165],
  [204, 'Food', 'South Indian', 'Mysore Masala Dosa', 165],
  [205, 'Food', 'South Indian', 'Mysore Plain Dosa', 155],
  [206, 'Food', 'South Indian', 'Mysore Cheese Dosa', 180],
  [207, 'Food', 'South Indian', 'Paneer Dosa', 180],
  [208, 'Food', 'South Indian', 'M&M Special Dosa', 195],
  [209, 'Food', 'South Indian', 'Plain Uttapam', 110],
  [210, 'Food', 'South Indian', 'Onion Uttapam', 130],
  [211, 'Food', 'South Indian', 'Tomato Uttapam', 130],
  [212, 'Food', 'South Indian', 'Masala Uttapam', 130],
  [213, 'Food', 'South Indian', 'Idli Sambar', 80],
  [214, 'Food', 'South Indian', 'Vada Sambar', 90],
  [215, 'Food', 'South Indian', 'Fried Idli Sambar', 80],
];

function getPrepMinutes(category: MenuCategory, subcategory: string): number {
  if (category === 'Drinks') return 6;
  if (category === 'Desserts') return subcategory === 'Brownie' ? 12 : 6;
  if (subcategory === 'Salad' || subcategory === 'Papad' || subcategory === 'Raita') return 7;
  if (subcategory === 'Indian Bread' || subcategory === 'Chapati') return 9;
  if (subcategory === 'Sizzler' || subcategory === 'Biryani') return 20;
  return 15;
}

export const APPROVED_MENU_VERSION = 'approved-menu-v5';

export const FULL_215_MENU: MenuItem[] = RAW_CATALOG.map(
  ([id, category, subcategory, name, priceInr, badge = null, imageUrl = null]) => ({
    id,
    name,
    category,
    subcategory,
    description: `Freshly prepared 100% pure-vegetarian ${name} from our ${subcategory} kitchen.`,
    priceInr,
    badge,
    isJainAvailable: !name.toLowerCase().includes('garlic') && !name.toLowerCase().includes('onion'),
    isVegan:
      category === 'Drinks' && !subcategory.includes('Shakes')
        ? true
        : subcategory === 'Salad' || subcategory === 'Papad' || subcategory === 'Rice' || subcategory === 'Chapati',
    prepMins: getPrepMinutes(category, subcategory),
    imageUrl:
      imageUrl ??
      resolveDishPhotoUrl({
        id,
        name,
        category,
        subcategory,
        imageUrl: null,
      }),
    available: true,
    sortOrder: id,
  })
);
