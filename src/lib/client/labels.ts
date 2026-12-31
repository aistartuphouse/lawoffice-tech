/** "4. Material Breach" reads "Material Breach" on screen. */
export const elementName = (label: string) => label.replace(/^\s*\d+[.)]\s*/, "").trim() || label;
