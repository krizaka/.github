// The maven-metadata.xml of one artifact: the versions a Maven client may choose from.

/** The versions a maven-metadata.xml announces, oldest first. */
export const publishedVersions = (xml) => [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((match) => match[1].trim());

/** `20261226050000`: the UTC form Maven writes in `lastUpdated`. */
const mavenTimestamp = (date) => date.toISOString().replaceAll(/\D/g, "").slice(0, 14);

/** The metadata that announces `version` after the `versions` already announced. */
export function mergedMetadata({ groupId, artifactId, versions, version, now }) {
  const all = [...versions.filter((known) => known !== version), version];
  return `<?xml version="1.0" encoding="UTF-8"?>
<metadata>
  <groupId>${groupId}</groupId>
  <artifactId>${artifactId}</artifactId>
  <versioning>
    <latest>${version}</latest>
    <release>${version}</release>
    <versions>
${all.map((known) => `      <version>${known}</version>`).join("\n")}
    </versions>
    <lastUpdated>${mavenTimestamp(now)}</lastUpdated>
  </versioning>
</metadata>
`;
}
