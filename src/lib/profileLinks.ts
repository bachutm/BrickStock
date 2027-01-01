export type ProfilePlatform = "bricklink" | "rebrickable" | "brickowl" | "klockoradar";

export const PLATFORM_HOME: Record<ProfilePlatform, string> = {
  bricklink: "https://www.bricklink.com/",
  rebrickable: "https://rebrickable.com/",
  brickowl: "https://www.brickowl.com/",
  klockoradar: "https://klockoradar.pl/",
};

/** BrickLink order detail page, or null when the id is empty. */
export function bricklinkOrderUrl(orderId: string | null | undefined): string | null {
  const id = orderId?.trim();
  if (!id) return null;
  return `https://www.bricklink.com/orderDetail.asp?ID=${encodeURIComponent(id)}`;
}

/** BrickLink store page. Path uses the member username, not the store display name. */
export function bricklinkStoreUrl(username: string | null | undefined): string | null {
  const name = username?.trim();
  if (!name) return null;
  return `https://store.bricklink.com/${encodeURIComponent(name)}#/terms`;
}

/** Public user page, or null when the platform has no profile URL / no username. */
export function userProfileUrl(
  platform: ProfilePlatform,
  username: string | null | undefined,
): string | null {
  const name = username?.trim();
  if (!name) return null;
  const encoded = encodeURIComponent(name);
  if (platform === "bricklink") {
    return bricklinkStoreUrl(name);
  }
  if (platform === "rebrickable") {
    return `https://rebrickable.com/users/${encoded}/`;
  }
  return null;
}
