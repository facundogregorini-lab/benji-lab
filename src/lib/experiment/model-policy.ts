/** Both Astra releases use the verified standard tariff. Keep legacy support for
 * historical records and responses already in progress when the release changes. */
export function hasVerifiedDecisorPricing(model: string, configuredModel: string): boolean {
  return model === configuredModel || (
    (configuredModel === "gpt-6.2-astra" || configuredModel === "gpt-6.3-astra") &&
    (model === "gpt-6.2-astra" || model === "gpt-6.3-astra")
  );
}
