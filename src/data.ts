// Invented mock data. Replace once a data source is chosen.
export type Anime = { id: string; title: string; genre: string; hue: number; year: number; episodes: number };
export const anime: Anime[] = ["Paper Lantern Drift|Fantasy","Signal at Dusk|Sci-fi","Nine Tails Cafe|Slice of life","Iron Tide|Action","Moonlit Courier|Fantasy","Static Bloom|Sci-fi","Rooftop Encore|Slice of life","Ashen Blade|Action"]
  .map((s, i) => { const [title, genre] = s.split("|"); return { id: String(i + 1), title, genre, hue: (i * 47 + 200) % 360, year: 2026 - (i % 3), episodes: 12 + (i % 2) * 12 }; });
