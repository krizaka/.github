// A rule change reaches every repository (krizaka-internal#879): the matrix proves the bump happened, not only that the
// receiver exists. A repository is red when it still pins a family version older than one published more than the grace ago.
import test from "node:test";
import assert from "node:assert/strict";
import { compareVersions, GRACE_DAYS, isPlainVersion, lateJava, lateSince, mavenPins, renderVersions, versionsToTake, versionsVerdict } from "../scripts/conformance-versions.mjs";

const DAY = 86_400_000;
const NOW = Date.parse("2026-11-01T00:00:00Z");

test("a plain version is x.y.z and nothing else", () => {
  assert.equal(isPlainVersion("1.2.3"), true);
  for (const other of ["^1.2.3", "1.2.3-beta.1", "workspace:*", "latest", "", undefined, null]) assert.equal(isPlainVersion(other), false, String(other));
});

test("versions compare by number, not by text", () => {
  assert.ok(compareVersions("0.9.0", "0.20.0") < 0);
  assert.ok(compareVersions("1.0.0", "0.20.0") > 0);
  assert.equal(compareVersions("0.6.0", "0.6.0"), 0);
});

test("a release outranks its pre-releases", () => {
  assert.ok(compareVersions("1.0.0", "1.0.0-SNAPSHOT") > 0);
  assert.ok(compareVersions("1.0.0-alpha", "1.0.0-beta") < 0);
  assert.ok(compareVersions("1.0.1-alpha", "1.0.0") > 0);
});

test("maven pins: krizaka-parent, the BOM through its property, and the family property", () => {
  const pom = `<project><parent><groupId>com.krizaka</groupId><artifactId>krizaka-parent</artifactId><version>0.3.3</version></parent>
    <properties><krizaka-build.version>0.3.3</krizaka-build.version></properties>
    <dependencyManagement><dependencies><dependency><groupId>com.krizaka</groupId><artifactId>krizaka-bom</artifactId><version>\${krizaka-build.version}</version></dependency></dependencies></dependencyManagement></project>`;
  assert.deepEqual(mavenPins(pom), [
    { name: "krizaka-bom", have: "0.3.3" },
    { name: "krizaka-parent", have: "0.3.3" },
  ]);
  assert.deepEqual(mavenPins("<project><properties><krizaka.version>0.5.0</krizaka.version></properties></project>"), [{ name: "krizaka-bom", have: "0.5.0" }]);
  assert.deepEqual(mavenPins("<project><parent><artifactId>krizaka-parent</artifactId><version>${project.version}</version></parent></project>"), []);
});

test("late since the first version after the one in use, overdue once the days of grace have passed", () => {
  const at = (d) => new Date(NOW - d * DAY).toISOString();
  const times = { "0.17.0": at(9), "0.18.0": at(8), "0.19.0": at(4), "0.20.0": at(1), "0.21.0-beta.1": at(9), "0.22.0": at(9), created: at(99) };
  assert.deepEqual(lateSince("0.17.0", { version: "0.20.0", times }, NOW), { since: at(8), days: 8, grace: GRACE_DAYS, overdue: true });
  assert.deepEqual(lateSince("0.19.0", { version: "0.20.0", times }, NOW), { since: at(1), days: 1, grace: GRACE_DAYS, overdue: false });
  assert.deepEqual(lateSince("0.19.0", { version: "0.20.0", times: { "0.20.0": at(GRACE_DAYS) } }, NOW).overdue, true);
  assert.deepEqual(lateSince("0.19.0", { version: "0.20.0", times: {} }, NOW), { since: null, days: 0, grace: GRACE_DAYS, overdue: false });
});

test("what a version has to take: the last one that breaks nothing, then the latest when it breaks (krizaka-internal#8421)", () => {
  const legs = (have, latest, ...versions) => versionsToTake(have, latest, [latest, ...versions]).map((leg) => `${leg.scope} ${leg.latest}`);
  assert.deepEqual(legs("5.13.0", "6.0.0", "5.13.0", "5.15.0", "5.9.0", "5.14.1", "5.16.0-beta.1"), ["wave 5.15.0", "breaking 6.0.0"]);
  assert.deepEqual(legs("5.13.0", "7.1.0", "6.0.0", "5.13.0"), ["breaking 7.1.0"], "a major between the two is not a stop");
  assert.deepEqual(legs("5.13.0", "5.14.0"), ["wave 5.14.0"]);
  assert.deepEqual(legs("0.4.1", "0.6.0", "0.4.3", "0.5.0"), ["wave 0.4.3", "breaking 0.6.0"], "for a 0.x the minor plays the part of the major");
  assert.deepEqual(legs("0.4.1", "1.0.0", "0.4.3", "0.5.0"), ["wave 0.4.3", "breaking 1.0.0"]);
});

test("a package that leaves 0.x has the delay of a new major, since the first version it misses that breaks", () => {
  const at = (d) => new Date(NOW - d * DAY).toISOString();
  const times = { "0.4.0": at(30), "0.4.1": at(20), "0.5.0": at(10), "1.0.0": at(1) };
  assert.deepEqual(lateSince("0.4.0", { version: "1.0.0", times }, NOW), { since: at(10), days: 10, grace: 14, overdue: false });
  assert.deepEqual(lateSince("0.4.0", { version: "0.4.1", times }, NOW), { since: at(20), days: 20, grace: GRACE_DAYS, overdue: true });
});

test("the Java pins behind the latest release; none when it was not read", () => {
  const pins = [{ name: "krizaka-bom", have: "0.9.0" }, { name: "krizaka-parent", have: "0.8.0" }];
  const release = { version: "0.9.0", times: { "0.9.0": new Date(NOW - 5 * DAY).toISOString() } };
  assert.deepEqual(lateJava(pins, release, NOW).map((p) => [p.name, p.have, p.latest, p.days, p.overdue]), [["krizaka-parent", "0.8.0", "0.9.0", 5, true]]);
  assert.deepEqual(lateJava(pins, null, NOW), []);
  const major = { version: "2.0.0", times: { "1.0.0": NOW - 40 * DAY, "1.1.0": NOW - 5 * DAY, "2.0.0": NOW - 5 * DAY } };
  const times = Object.fromEntries(Object.entries(major.times).map(([version, at]) => [version, new Date(at).toISOString()]));
  const legs = lateJava([{ name: "krizaka-bom", have: "1.0.0" }], { ...major, times }, NOW);
  assert.deepEqual(legs.map((p) => [p.latest, p.grace, p.overdue]), [["1.1.0", 3, true], ["2.0.0", 14, false]]);
});

test("the verdict names what is behind; nothing pinned is green", () => {
  assert.deepEqual(versionsVerdict([]), { ok: true, why: "" });
  const v = versionsVerdict([{ name: "@krizaka/config", have: "0.19.0", latest: "0.20.0", days: 10 }]);
  assert.equal(v.ok, false);
  assert.match(v.why, /@krizaka\/config 0\.19\.0 < 0\.20\.0 \(published 10 days ago\)/);
  const placed = (folder) => versionsVerdict([{ name: "@krizaka/ui", have: "5.3.0", latest: "5.12.0", days: 4, folder }]).why;
  assert.equal(placed("apps/web"), "the bump never landed: @krizaka/ui 5.3.0 < 5.12.0 in apps/web (published 4 days ago)");
  assert.equal(placed("."), "the bump never landed: @krizaka/ui 5.3.0 < 5.12.0 (published 4 days ago)");
});

test("the versions table says once what many folders share", () => {
  const late = { name: "@krizaka/ui", have: "5.3.0", latest: "5.12.0" };
  assert.match(renderVersions({ a: { pins: [late], behind: [{ ...late, folder: "a" }, { ...late, folder: "b" }] } }), /\| @krizaka\/ui 5\.3\.0 → 5\.12\.0 \|$/);
});

test("the versions table: one row per repository, current or behind", () => {
  const md = renderVersions({ a: { pins: [{ name: "@krizaka/ui", have: "3.75.0" }], behind: [] }, b: { pins: [{ name: "krizaka-parent", have: "0.3.3" }], behind: [{ name: "krizaka-parent", have: "0.3.3", latest: "0.6.0", days: 9 }] } });
  assert.match(md, /\| a \| @krizaka\/ui 3\.75\.0 \| current \|/);
  assert.match(md, /\| b \| krizaka-parent 0\.3\.3 \| krizaka-parent 0\.3\.3 → 0\.6\.0 \|/);
});

const uiFamily = (more = {}) =>
  ["ui", "tokens", "tailwind"].map((name) => ({ name: `@krizaka/${name}`, family: "krizaka-ui", folder: "apps/web", have: "5.13.0", latest: "6.0.0", days: 15, ...more }));

test("a family late as a whole is one move in the table and in the verdict, with both versions", () => {
  const behind = uiFamily();
  assert.match(renderVersions({ a: { pins: [behind[0]], behind } }), /\| krizaka-ui 5\.13\.0 → 6\.0\.0 \|$/);
  assert.equal(versionsVerdict(behind).why, "the bump never landed: krizaka-ui 5.13.0 < 6.0.0 in apps/web (published 15 days ago)");
  const mixed = [...behind, { ...behind[0], folder: ".", have: "5.9.0", days: 20 }];
  assert.equal(versionsVerdict(mixed).why, "the bump never landed: krizaka-ui 5.9.0 / 5.13.0 < 6.0.0 in apps/web, . (published 20 days ago)");
});

test("a family late on a minor and on a major is one row for each", () => {
  const behind = [...uiFamily({ scope: "wave", latest: "5.15.0", days: 4 }), ...uiFamily({ scope: "breaking" })];
  assert.match(renderVersions({ a: { pins: [behind[0]], behind } }), /\| krizaka-ui 5\.13\.0 → 5\.15\.0, krizaka-ui 5\.13\.0 → 6\.0\.0 \|$/);
});

test("packages of one repository that have not the same latest version keep their own line, and so does a package alone", () => {
  const [ui, tokens] = uiFamily();
  const own = versionsVerdict([ui, { ...tokens, latest: "0.31.0", have: "0.30.0" }]).why;
  assert.match(own, /@krizaka\/ui 5\.13\.0 < 6\.0\.0 .*@krizaka\/tokens 0\.30\.0 < 0\.31\.0/);
  assert.match(versionsVerdict([ui, { ...ui, folder: "site" }]).why, /@krizaka\/ui .* in apps\/web .*@krizaka\/ui .* in site /);
});
