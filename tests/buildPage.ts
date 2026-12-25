// The server sends the built page, so the tests need it as well.
export default async function setup(): Promise<void> {
  const { buildWeb } = (await import("../scripts/build-web.mjs")) as { buildWeb: () => Promise<void> };
  await buildWeb();
}
