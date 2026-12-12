/** An incomplete account tuple cannot distinguish users of the same workspace. */
export function readAccountAttributes(
  doc: Document,
  attributes: readonly string[] | undefined,
): string[] | null {
  if (!attributes?.length) return null;
  const values: string[] = [];
  for (const attribute of attributes) {
    const value = doc.documentElement.getAttribute(attribute);
    if (!value?.trim()) return null;
    values.push(value);
  }
  return values;
}
