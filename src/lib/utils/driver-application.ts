export function canSubmitDriverApplication(
  driver: { status: string } | null,
): boolean {
  return driver === null || driver.status === "pending" ||
    driver.status === "rejected";
}
