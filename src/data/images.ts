// Hot-linked Unsplash photography (free licence). <Photo> shows a solid fallback if offline.
const u = (id: string, w = 1200) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=75`

export const IMAGES = {
  hero: u('1517836357463-d25dfeac3438'),
  gym: u('1534438327276-14e5300c3a48'),
  barbell: u('1581009146145-b5ef050c2e1e'),
  dumbbells: u('1583454110551-21f2fa2afe61'),
  run: u('1552674605-db6ffd4facb5'),
  home: u('1571019613454-1cb2f99b2d8b'),
  food: u('1585937421612-70a008356fbe'),
}
