import { Capacitor, registerPlugin } from "@capacitor/core";
import { freshLocation, type LocationFix } from "./location";

export const NativeDriverLocation = registerPlugin<{
  getCurrentPosition(): Promise<LocationFix>;
  start(config: {
    url: string;
    key: string;
    token: string;
    userId: string;
  }): Promise<void>;
  stop(): Promise<void>;
  getStatus(): Promise<{
    running: boolean;
    error: string;
    userId: string;
    fix?: LocationFix;
  }>;
}>("DriverLocation");

export async function currentLocation(): Promise<LocationFix> {
  let fix: LocationFix;
  if (Capacitor.getPlatform() === "android")
    fix = await NativeDriverLocation.getCurrentPosition();
  else {
    if (!navigator.geolocation)
      throw new Error("Perangkat tidak mendukung GPS.");
    const position = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 12000,
      }),
    );
    fix = {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy,
      timestamp: position.timestamp,
    };
  }
  if (!freshLocation(fix))
    throw new Error(
      "GPS belum akurat. Aktifkan lokasi presisi dan coba di tempat terbuka.",
    );
  return fix;
}
