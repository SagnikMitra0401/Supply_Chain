export function testDatabase(uri, label) {
  if (typeof label !== 'string' || !/^[a-z0-9]+$/.test(label)) {
    throw new Error('testDatabase requires a lowercase alphanumeric label');
  }

  const parsed = new URL(uri);
  const current = parsed.pathname.replace(/^\//, '');
  const base = current.endsWith('_test') ? current.slice(0, -'_test'.length) : current;
  const name = `${base || 'supply_chain'}_${label}_test`;
  parsed.pathname = `/${name}`;

  return { uri: parsed.toString(), name };
}
