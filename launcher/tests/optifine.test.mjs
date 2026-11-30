import assert from "node:assert/strict";
import { test } from "node:test";
import { editionLabel, parseDownloadsPage, parseOptifineFile } from "../electron/optifine.js";

test("parses OptiFine file names", () => {
  assert.deepEqual(parseOptifineFile("OptiFine_1.20.1_HD_U_I6.jar"), { file: "OptiFine_1.20.1_HD_U_I6.jar", mc: "1.20.1", edition: "HD_U_I6", preview: false });
  assert.equal(parseOptifineFile("preview_OptiFine_26.2_HD_U_K2_pre5.jar").preview, true);
  assert.equal(parseOptifineFile("preview_OptiFine_26.2_HD_U_K2_pre5.jar").mc, "26.2");
  assert.equal(parseOptifineFile("../evil.jar"), null);
  assert.equal(parseOptifineFile("OptiFine_1.20.1_HD_U_I6.jar.exe"), null);
  assert.equal(editionLabel("HD_U_K2_pre5"), "HD U K2 pre5");
});

test("reads versions from the downloads page", () => {
  const html = `<h2>Minecraft 1.20.1</h2>
  <tr class='downloadLine downloadLinePreview'><td class='colFile'>OptiFine HD U I7 pre1</td>
  <td class='colMirror'><a href="http://optifine.net/adloadx?f=preview_OptiFine_1.20.1_HD_U_I7_pre1.jar">(Mirror)</a></td>
  <td class='colForge'>Forge N/A</td><td class='colDate'>02.03.2026</td></tr>
  <tr class='downloadLine downloadLineMain'><td class='colFile'>OptiFine HD U I6</td>
  <td class='colDownload'><a href="http://adfoc.us/serve/sitelinks/?id=1&url=http://optifine.net/adloadx?f=OptiFine_1.20.1_HD_U_I6.jar&x=aa">Download</a></td>
  <td class='colMirror'><a href="http://optifine.net/adloadx?f=OptiFine_1.20.1_HD_U_I6.jar">(Mirror)</a></td>
  <td class='colForge'>Forge 47.2.0</td><td class='colDate'>21.12.2023</td></tr>`;
  const list = parseDownloadsPage(html);
  assert.equal(list.length, 2);
  assert.equal(list[0].forge, null);
  assert.equal(list[1].forge, "47.2.0");
  assert.equal(list[1].name, "OptiFine HD U I6");
});
