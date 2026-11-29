/** Leafly's Asset classes (GLOSSARY.md), safe to import in the browser. */
export const ASSET_CLASSES = ["Stocks", "Bonds", "Cash", "Real estate", "Crypto", "Other"] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];
/** A Fund's split across Asset classes, as fractions that add up to 1. */
export type Allocation = Partial<Record<AssetClass, number>>;

/** Lowercase, hyphenated, for URLs: "Real estate" as "real-estate". */
export const assetClassSlug = (c: AssetClass) => c.toLowerCase().replace(/ /g, "-");
