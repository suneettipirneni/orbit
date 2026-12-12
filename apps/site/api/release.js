const repository = "suneettipirneni/orbit";
const filename = "Orbit-macOS-arm64.dmg";

export async function latestInstaller(request = fetch) {
  // A source-only release should not hide the last usable installer.
  const signal = AbortSignal.timeout(4500);
  for (let page = 1; page <= 3; page++) {
    const response = await request(
      `https://api.github.com/repos/${repository}/releases?per_page=30&page=${page}`,
      { headers: { "User-Agent": "orbit-download-site" }, signal },
    );
    if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
    const releases = await response.json();
    for (const release of releases) {
      const tag = release.tag_name;
      if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(tag)) continue;
      const asset = release.assets.find(
        (file) => file.name === filename && file.state === "uploaded" && file.size > 0,
      );
      if (!asset) continue;
      const base = `https://github.com/${repository}/releases`;
      return { tag, notes: `${base}/tag/${tag}`, url: `${base}/download/${tag}/${filename}` };
    }
    if (releases.length < 30) break;
  }
  return null;
}

export default async function release(_request, response) {
  response.setHeader("Content-Type", "application/json");
  try {
    const installer = await latestInstaller();
    response.setHeader(
      "Cache-Control",
      installer ? "public, max-age=0, s-maxage=120, stale-while-revalidate=60" : "no-store",
    );
    response.end(JSON.stringify(installer));
  } catch (error) {
    console.error("Release lookup failed", error.message);
    response.statusCode = 503;
    response.setHeader("Cache-Control", "no-store");
    response.end("null");
  }
}
