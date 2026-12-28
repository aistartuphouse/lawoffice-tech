/** "attorney_review" as people write it: "Attorney review". */
export const words = (text: string) =>
  text.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
