import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { neoforgePrefix } from "../electron/forge.js";
import { Log4jReader } from "../electron/launch.js";
import { buildArgs, libraryFiles, mavenPath, mergeVersion, ruleAllows } from "../electron/versions.js";

const win = { name: "windows", arch: "x64" };

describe("rules", () => {
  test("no rules means allowed", () => assert.equal(ruleAllows(undefined, { os: win }), true));
  test("OS rules", () => {
    assert.equal(ruleAllows([{ action: "allow", os: { name: "osx" } }], { os: win }), false);
    assert.equal(ruleAllows([{ action: "allow" }, { action: "disallow", os: { name: "windows" } }], { os: win }), false);
  });
  test("feature rules", () => {
    const r = [{ action: "allow", features: { is_demo_user: true } }];
    assert.equal(ruleAllows(r, { os: win, features: {} }), false);
    assert.equal(ruleAllows(r, { os: win, features: { is_demo_user: true } }), true);
  });
});

describe("libraries", () => {
  test("maven paths", () => {
    assert.equal(mavenPath("org.ow2.asm:asm:9.10.1"), "org/ow2/asm/asm/9.10.1/asm-9.10.1.jar");
    assert.equal(mavenPath("a.b:c:1.0:natives-windows"), "a/b/c/1.0/c-1.0-natives-windows.jar");
    assert.equal(mavenPath("a.b:c:1.0@zip"), "a/b/c/1.0/c-1.0.zip");
  });

  test("keeps Forge's locally generated files, with no download url", () => {
    const files = libraryFiles({ libraries: [{ name: "net.neoforged:neoforge:1:client", downloads: { artifact: { path: "x/neo-client.jar", url: "" } } }] }, win);
    assert.deepEqual(files.map((f) => [f.path, f.url, f.classpath]), [["x/neo-client.jar", null, true]]);
  });

  test("Fabric-style libraries get their maven url", () => {
    const [f] = libraryFiles({ libraries: [{ name: "org.ow2.asm:asm:9.10.1", url: "https://maven.fabricmc.net/" }] }, win);
    assert.equal(f.url, "https://maven.fabricmc.net/org/ow2/asm/asm/9.10.1/asm-9.10.1.jar");
  });

  test("skips libraries for other systems and unpacks old-style natives", () => {
    const files = libraryFiles(
      {
        libraries: [
          { name: "mac:only:1", rules: [{ action: "allow", os: { name: "osx" } }], downloads: { artifact: { path: "m.jar", url: "u" } } },
          { name: "org.lwjgl:lwjgl:2", natives: { windows: "natives-windows-${arch}" }, downloads: { classifiers: { "natives-windows-64": { path: "n.jar", url: "u2" } } } },
        ],
      },
      win,
    );
    assert.deepEqual(files.map((f) => [f.path, Boolean(f.natives)]), [["n.jar", true]]);
  });
});

test("a loader's libraries replace vanilla's copy of the same library", () => {
  const vanilla = { id: "1.21.1", mainClass: "net.minecraft.client.main.Main", libraries: [{ name: "org.ow2.asm:asm:9.6" }, { name: "x:y:1" }], arguments: { game: ["--a"], jvm: ["-Dj"] } };
  const loader = { id: "fabric-x", mainClass: "Knot", libraries: [{ name: "org.ow2.asm:asm:9.10.1" }], arguments: { game: [], jvm: ["-Dfabric"] } };
  const m = mergeVersion(vanilla, loader);
  assert.equal(m.mainClass, "Knot");
  assert.deepEqual(m.libraries.map((l) => l.name), ["org.ow2.asm:asm:9.10.1", "x:y:1"]);
  assert.deepEqual(m.arguments.jvm, ["-Dj", "-Dfabric"]);
});

test("builds a command line from version arguments", () => {
  const version = {
    mainClass: "Main",
    arguments: { jvm: ["-cp", "${classpath}", { rules: [{ action: "allow", os: { name: "osx" } }], value: "-XstartOnFirstThread" }], game: ["--username", "${auth_player_name}", { rules: [{ action: "allow", features: { is_demo_user: true } }], value: "--demo" }] },
  };
  const args = buildArgs(version, { classpath: "a;b", auth_player_name: "Steve", loggingArgs: [] }, { os: win, memoryMb: 2048 });
  assert.deepEqual(args, ["-Xmx2048M", "-Xms512M", "-cp", "a;b", "Main", "--username", "Steve"]);
});

test("NeoForge version numbers follow the game version", () => {
  assert.equal(neoforgePrefix("1.21.1"), "21.1.");
  assert.equal(neoforgePrefix("1.21"), "21.0.");
  assert.equal(neoforgePrefix("26.3"), "26.3.0.");
  assert.equal(neoforgePrefix("26.1.2"), "26.1.2.");
});

test("turns Minecraft's XML log events into plain lines", () => {
  const r = new Log4jReader();
  assert.deepEqual(r.push("plain line"), ["plain line"]);
  assert.deepEqual(r.push('<log4j:Event logger="x" timestamp="0" level="INFO" thread="Render thread">'), []);
  const out = r.push("  <log4j:Message><![CDATA[Hello]]></log4j:Message>\n</log4j:Event>");
  assert.equal(out.length, 1);
  assert.match(out[0], /\[Render thread\/INFO\]: Hello$/);
});

test("offline players match vanilla's IDs and need dev mode", async () => {
  const { addOfflineAccount, offlineUuid, setDevOffline } = await import("../electron/accounts.js");
  assert.equal(offlineUuid("Notch"), "b50ad385829d3141a2167e7d7539ba7f");
  setDevOffline(false);
  await assert.rejects(addOfflineAccount("Steve"), /only available in the dev build/);
});
