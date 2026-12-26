// The maven-metadata.xml of one artifact: the versions a Maven client may choose from.

/** The versions a maven-metadata.xml announces, oldest first. */
export const publishedVersions = (xml) => [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((match) => match[1].trim());

/** `20261226050000`: the UTC form Maven writes in `lastUpdated`. */
const mavenTimestamp = (date) => date.toISOString().replaceAll(/\D/g, "").slice(0, 14);

/** Versions in number order: 0.9.0 before 0.10.0. */
const byNumber = (a, b) => a.localeCompare(b, "en", { numeric: true });

/** The metadata that announces `version` with the `versions` already announced; the latest is the highest, whatever came last. */
export function mergedMetadata({ groupId, artifactId, versions, version, now }) {
  const all = [...versions.filter((known) => known !== version), version].sort(byNumber);
  const latest = all.at(-1);
  return `<?xml version="1.0" encoding="UTF-8"?>
<metadata>
  <groupId>${groupId}</groupId>
  <artifactId>${artifactId}</artifactId>
  <versioning>
    <latest>${latest}</latest>
    <release>${latest}</release>
    <versions>
${all.map((known) => `      <version>${known}</version>`).join("\n")}
    </versions>
    <lastUpdated>${mavenTimestamp(now)}</lastUpdated>
  </versioning>
</metadata>
`;
}
