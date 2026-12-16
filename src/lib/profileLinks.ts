export type ProfilePlatform = "bricklink" | "rebrickable" | "brickowl" | "klockoradar";

export const PLATFORM_HOME: Record<ProfilePlatform, string> = {
  bricklink: "https://www.bricklink.com/",
  rebrickable: "https://rebrickable.com/",
  brickowl: "https://www.brickowl.com/",
  klockoradar: "https://klockoradar.pl/",
};

/** Public user page, or null when the platform has no profile URL / no username. */
export function userProfileUrl(
  platform: ProfilePlatform,
  username: string | null | undefined,
): string | null {
  const name = username?.trim();
  if (!name) return null;
  const encoded = encodeURIComponent(name);
  if (platform === "bricklink") {
    return `https://www.bricklink.com/v2/browse.page?u=${encoded}`;
  }
  if (platform === "rebrickable") {
    return `https://rebrickable.com/users/${encoded}/`;
  }
  return null;
}
