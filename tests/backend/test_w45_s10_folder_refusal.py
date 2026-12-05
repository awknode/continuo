"""Lane w45-s10 item 3: every folder_not_approved answer names the refused folder, where else it is approved and the
artist's way; it never approves anything. Real composition root and project; never contacts ComfyUI.

Seen in the 1.1.2 agent probe (#57): continuo_image_import with project_ref answered 403 "Folder not approved." for a
file in in/, which the artist had approved for Loose work; the agent could not tell which folder or why.
"""
from __future__ import annotations

import asyncio
import json
from pathlib import Path

from tests.backend import test_w45_med107_import_roots as base
from tests.backend.test_agent_route_tools import load_tools


class FolderRefusalTests(base.ImportRootsTests):
    async def tool(self, name: str, **args):
        return json.loads(await load_tools().handlers_for(self.api)[name](args))

    def body(self, path: Path, *, project: bool = True, roots=None):
        import secrets
        return {"schema": "studio.image-import-request/1", "owner_scope": base.SCOPE, "operation_id": "imgop_" + secrets.token_hex(16),
                "path": str(path), "approved_roots": roots or [], **({"project_ref": self.ref()} if project else {})}

    def assert_named(self, data: dict, folder: Path) -> str:
        self.assertEqual(data["reason_code"], "folder_not_approved", data)
        message = data["message"]
        self.assertIn(str(folder), message, data)
        self.assertEqual(data.get("folder"), str(folder), data)
        self.assertIn("artist", message, data)
        return message

    async def test_the_probe_case_names_the_folder_and_that_loose_work_approved_it(self) -> None:
        path = self.put(self.loose)  # approved for Loose work only
        out = await self.tool("continuo_image_import", **self.body(path))
        self.assertFalse(out["ok"], out)
        message = self.assert_named(out["data"], self.loose)
        self.assertIn("Harbour", message, out)  # the project that was asked
        self.assertIn("Loose work", message, out)  # where it is approved
        self.assertEqual(out["data"]["approved_in"], ["Loose work"], out)
        self.assertIn("Approved folders", message, out)  # the artist's way, in the page

    async def test_a_folder_approved_nowhere_says_so(self) -> None:
        path = self.put(self.outside)
        out = await self.tool("continuo_image_import", **self.body(path))
        self.assert_named(out["data"], self.outside)
        self.assertEqual(out["data"]["approved_in"], [], out)

    async def test_hermes_naming_an_unapproved_root_is_named_too(self) -> None:
        path = self.put(self.outside)
        out = await self.tool("continuo_image_import", **self.body(path, project=False, roots=[str(self.outside)]))
        self.assert_named(out["data"], self.outside)
        self.assertIn("Loose work", out["data"]["message"], out)

    async def test_the_refusal_approves_nothing(self) -> None:
        path = self.put(self.loose)
        before = self.api._loose_work_folders().read()
        await self.tool("continuo_image_import", **self.body(path))
        self.assertEqual(self.api._loose_work_folders().read(), before)
        manifest = self.recent.project_store.read_project(self.project, expected_project_id=self.pid)
        self.assertEqual(manifest["approved_roots"], [str(self.sound)])

    async def test_media_routes_answer_the_same_shape(self) -> None:
        path = self.put(self.outside, "probe.png")
        out = await self.tool("continuo_media_probe", path=str(path), approved_roots=[str(self.outside)], project_ref=self.ref())
        self.assert_named(out["data"], self.outside)
        listed = await self.tool("continuo_media_list", approved_roots=[str(self.outside)])
        self.assert_named(listed["data"], self.outside)

    async def test_a_folder_decision_by_hermes_says_it_is_the_artists(self) -> None:
        # w45-s11 item 5 (cold review of s10, test honesty): this assertion was conditional and never ran (the write sent
        # expected_revision=0, which the request model refuses before any folder check). Now a real state write that
        # changes the output folder is refused, unconditionally, and nothing is written.
        read = (await self.tool("continuo_project_state", project_ref=self.ref()))["data"]
        state = dict(read["state"], outputFolder=str(self.outside))
        out = await self.tool("continuo_project_state_write", project_ref=self.ref(), expected_revision=read["revision"], state=state)
        data = out.get("data") or {}
        self.assertEqual(data.get("reason_code"), "folder_not_approved", out)
        self.assertIn("artist", data["message"], out)
        self.assertIn("Hermes can neither approve nor change them", data["message"], out)
        again = (await self.tool("continuo_project_state", project_ref=self.ref()))["data"]
        self.assertEqual(again["revision"], read["revision"], again)
        token = self.api._FILM_CALLER.set("hermes")
        try:
            answer = await self.api.projects_loose_folders(self.api.LooseFoldersWriteRequest(approved_roots=[str(self.outside)]))
        finally:
            self.api._FILM_CALLER.reset(token)
        self.assertEqual(answer["reason_code"], "folder_not_approved", answer)
        self.assertIn("artist", answer["message"], answer)
        self.assertNotIn(str(self.outside), json.dumps(self.api._loose_work_folders().read()))


# The inherited tests of the base class run in their own file.
for _name in [n for n in dir(base.ImportRootsTests) if n.startswith("test_")]:
    setattr(FolderRefusalTests, _name, None)
