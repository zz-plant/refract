/** Whether wiki runs look up account classes and ages (list=users). Off with --no-account-classes or REFRACT_ACCOUNT_CLASSES=off. */
let enabled = true;

export function setAccountClassesEnabled(value: boolean): void {
  enabled = value;
}

export function accountClassesEnabled(): boolean {
  if (!enabled) return false;
  const env = process.env.REFRACT_ACCOUNT_CLASSES?.trim().toLowerCase();
  return env !== "off" && env !== "0" && env !== "false";
}
