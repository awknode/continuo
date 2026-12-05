import asyncio
import importlib.abc
import sys

from tests.backend.test_w21_pkg_sample import env


def test_dependencies_preparing_refuses_without_creating_project(env, monkeypatch):
    api, _call, tmp = env
    class RefusePillow(importlib.abc.MetaPathFinder):
        def find_spec(self, fullname, path=None, target=None):
            if fullname == 'PIL' or fullname.startswith('PIL.'):
                raise ModuleNotFoundError('Pillow preparing', name=fullname)
    for name in list(sys.modules):
        if name == 'PIL' or name.startswith('PIL.'):
            monkeypatch.delitem(sys.modules, name)
    monkeypatch.setattr(sys, 'meta_path', [RefusePillow(), *sys.meta_path])
    result = asyncio.run(api.projects_sample_open(api.ProjectSampleOpenRequest(parent=str(tmp / 'Projects'))))
    assert result['error']['code'] == 'dependencies_preparing'
    assert result['error']['retryable'] is True
    assert not (tmp / 'Projects').exists()


def test_storyboard_refusal_rolls_back(env, monkeypatch):
    api, _call, tmp = env
    async def refuse(_request):
        return {'error': {'code': 'bad_image'}}
    monkeypatch.setattr(api, 'image_producer_import', refuse)
    result = asyncio.run(api.projects_sample_open(api.ProjectSampleOpenRequest(parent=str(tmp / 'Projects'))))
    assert result['error']['code'] == 'sample_unavailable'
    assert not (tmp / 'Projects' / 'Sample film').exists()
    assert asyncio.run(api.projects_recent())['projects'] == []
