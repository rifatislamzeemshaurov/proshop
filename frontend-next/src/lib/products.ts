import { photos } from "./photos";

export type Product = {
  id: string;
  name: string;
  tagline: string;
  /** "/img/..." for bundled photos (many sizes), "/images/..." for photos uploaded by an admin. */
  image: string;
  description: string;
  brand: string;
  category: string;
  price: number;
  countInStock: number;
  rating: number;
  numReviews: number;
  accent: string;
};

const photo = (name: keyof typeof photos) => `/img/${photos[name]}`;

/** The starter catalog, so pages have real content before the API answers. Live data replaces it. */
export const products: Product[] = [
  {
    id: "1",
    name: "Airpods Wireless Bluetooth Headphones",
    tagline: "Sound that disappears into you.",
    image: photo("airpods"),
    description:
      "Bluetooth technology lets you connect it with compatible devices wirelessly High-quality AAC audio offers immersive listening experience Built-in microphone allows you to take calls while working",
    brand: "Apple",
    category: "Audio",
    price: 89.99,
    countInStock: 5,
    rating: 4.5,
    numReviews: 4,
    accent: "#7c5cff",
  },
  {
    id: "2",
    name: "iPhone 11 Pro 256GB Memory",
    tagline: "Triple camera. Zero compromise.",
    image: photo("phone"),
    description:
      "Introducing the iPhone 11 Pro. A transformative triple-camera system that adds tons of capability without complexity. An unprecedented leap in battery life",
    brand: "Apple",
    category: "Phones",
    price: 599.99,
    countInStock: 7,
    rating: 4,
    numReviews: 3,
    accent: "#ff5c8a",
  },
  {
    id: "3",
    name: "Cannon EOS 80D DSLR Camera",
    tagline: "Every frame, a statement.",
    image: photo("camera"),
    description:
      "Characterized by versatile imaging specs, the Canon EOS 80D further clarifies itself using a pair of robust focusing systems and an intuitive design",
    brand: "Cannon",
    category: "Cameras",
    price: 929.99,
    countInStock: 0,
    rating: 4,
    numReviews: 3,
    accent: "#ffb84d",
  },
  {
    id: "4",
    name: "Sony Playstation 4 Pro White Version",
    tagline: "Greatness awaits. In 4K.",
    image: photo("playstation"),
    description:
      "The ultimate home entertainment center starts with PlayStation. Whether you are into gaming, HD movies, television, music",
    brand: "Sony",
    category: "Gaming",
    price: 399.99,
    countInStock: 178,
    rating: 4.75,
    numReviews: 4,
    accent: "#3dd6ff",
  },
  {
    id: "5",
    name: "Logitech G-Series Gaming Mouse",
    tagline: "Precision at the speed of thought.",
    image: photo("mouse"),
    description:
      "Get a better handle on your games with this Logitech LIGHTSYNC gaming mouse. The six programmable buttons allow customization for a smooth playing experience",
    brand: "Logitech",
    category: "Gaming",
    price: 49.99,
    countInStock: 7,
    rating: 3.67,
    numReviews: 3,
    accent: "#4dffb0",
  },
  {
    id: "6",
    name: "Amazon Echo Dot 3rd Generation",
    tagline: "Your home, now listening.",
    image: photo("alexa"),
    description:
      "Meet Echo Dot - Our most popular smart speaker with a fabric design. It is our most compact smart speaker that fits perfectly into small space",
    brand: "Amazon",
    category: "Smart Home",
    price: 29.99,
    countInStock: 1,
    rating: 4,
    numReviews: 3,
    accent: "#ff7a3d",
  },
  {
    id: "27",
    name: "Studio Pro Headphones",
    tagline: "Studio-grade, everywhere.",
    image: photo("headphones"),
    description:
      "Over-ear wireless headphones with adaptive noise cancelling, 40-hour battery life and plush memory-foam cushions.",
    brand: "Sonic",
    category: "Audio",
    price: 249.99,
    countInStock: 14,
    rating: 4.67,
    numReviews: 3,
    accent: "#c77dff",
  },
  {
    id: "28",
    name: "Chrono Smartwatch",
    tagline: "Time, reimagined.",
    image: photo("smartwatch"),
    description:
      "Minimal smartwatch with always-on display, heart-rate tracking, GPS and a week-long battery.",
    brand: "Chrono",
    category: "Wearables",
    price: 179.99,
    countInStock: 9,
    rating: 4.67,
    numReviews: 3,
    accent: "#ff4d6d",
  },
  {
    id: "29",
    name: "Keychron Mechanical Keyboard",
    tagline: "Every keystroke, satisfying.",
    image: photo("keyboard"),
    description:
      "Hot-swappable mechanical keyboard with tactile switches, RGB backlight and wireless Bluetooth for up to three devices.",
    brand: "Keychron",
    category: "Accessories",
    price: 119.99,
    countInStock: 20,
    rating: 4.67,
    numReviews: 3,
    accent: "#8affc1",
  },
  {
    id: "30",
    name: "SkyView 4K Camera Drone",
    tagline: "See the world from above.",
    image: photo("drone"),
    description:
      "Foldable drone with a 4K gimbal camera, 30-minute flight time and obstacle avoidance on every side.",
    brand: "SkyView",
    category: "Cameras",
    price: 549.99,
    countInStock: 4,
    rating: 4.33,
    numReviews: 3,
    accent: "#5cc8ff",
  },
  {
    id: "31",
    name: "Pulse Portable Speaker",
    tagline: "Big sound. Anywhere.",
    image: photo("speaker"),
    description:
      "Waterproof Bluetooth speaker with 360-degree sound, deep bass and 20 hours of playtime.",
    brand: "Pulse",
    category: "Audio",
    price: 79.99,
    countInStock: 24,
    rating: 4.33,
    numReviews: 3,
    accent: "#ffd23d",
  },
  {
    id: "32",
    name: "Nova Tab 11 Tablet",
    tagline: "Create on the go.",
    image: photo("tablet"),
    description:
      "11-inch tablet with a 120Hz display, quad speakers and stylus support for notes and sketches.",
    brand: "Nova",
    category: "Tablets",
    price: 329.99,
    countInStock: 0,
    rating: 4.33,
    numReviews: 3,
    accent: "#b18cff",
  },
  {
    id: "33",
    name: "Immerse VR Headset",
    tagline: "Step inside the game.",
    image: photo("vr"),
    description:
      "Standalone VR headset with high-resolution lenses, hand tracking and a library of immersive games.",
    brand: "Immerse",
    category: "Gaming",
    price: 399.99,
    countInStock: 4,
    rating: 4.67,
    numReviews: 3,
    accent: "#ff6bd6",
  },
];

const byId = new Map(products.map((p) => [p.id, p]));
export const getProduct = (id: string) => byId.get(id);
