"""The Jobs tool's description matches its bounded Shoot listing."""
from tests.backend.test_agent_route_tools import load_tools


def test_active_and_waiting_takes_share_the_limit():
    texts = {name: description for name, _method, _path, description in load_tools().ROUTE_TOOLS}
    description = texts['continuo_jobs_list']
    assert 'The limit includes the active take; waiting takes follow in order.' in description
    assert 'never cut by limit' not in description
