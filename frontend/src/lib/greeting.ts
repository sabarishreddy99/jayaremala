/** "Good morning" / "Good afternoon" / "Good evening" by the visitor's clock.
 *  Reads the clock, so call it only where the render is client-only. */
export function timeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}
