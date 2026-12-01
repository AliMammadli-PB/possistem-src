import { fit } from "../../core/index.js";

export const meta = {
  name: "POS confirmation",
  desc: "A small check settles as three sparks move outward.",
  tags: ["ui", "confirmation"],
  size: [20, 20],
  origin: [10, 10],
  duration: 0.3,
  loop: false,
  fps: 30,
  bg: "dark",
  options: { palette: ["#1b7055", "#73cda9", "#d2f5e5"] },
};

export function draw(p, t, { palette }) {
  const [dark, green, light] = fit(palette, 3);
  const frame = Math.round(t * 30);
  const opacity = frame < 5 ? 1 : Math.max(0, (9 - frame) / 4);
  p.line(-5, 0, -2, 3, dark, opacity);
  p.line(-2, 3, Math.min(5, -1 + frame * 3), Math.max(-4, 2 - frame * 3), green, opacity);
  if (frame < 2 || frame > 7) return;
  const distance = Math.min(3, frame - 2);
  p.dot(-5 - distance, -3 - distance, green, opacity);
  p.dot(4 + distance, -5 - distance, light, opacity);
  p.dot(3 + distance, 4 + distance, green, opacity);
}
