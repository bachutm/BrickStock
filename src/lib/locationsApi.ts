import { invoke } from "@tauri-apps/api/core";
import type { Location, LocationInput } from "../types/location";

export async function listLocations(): Promise<Location[]> {
  return invoke<Location[]>("list_locations");
}

export async function createLocation(input: LocationInput): Promise<Location> {
  return invoke<Location>("create_location", { input });
}

export async function updateLocation(id: number, input: LocationInput): Promise<Location> {
  return invoke<Location>("update_location", { id, input });
}

export async function deleteLocation(id: number): Promise<void> {
  return invoke<void>("delete_location", { id });
}

export async function moveItemLocation(
  inventoryItemId: number,
  locationId: number | null,
): Promise<void> {
  return invoke<void>("move_item_location", {
    input: { inventoryItemId, locationId },
  });
}
