"""H3 video control refusals retain diagnostics without exposing internal names."""
import pytest
from tests.backend.test_h3_controls import _scalars, FRAMES
from tests.backend.helpers import load_repository_plugin_api


@pytest.mark.parametrize('controls, words, raw', [
    ({'recipe': 'custom', 'passes': [{'steps': 12, 'sampler': 'lcm', 'noise': False}]}, 'Noise of the first pass', 'passes[0].noise'),
    ({'recipe': 'custom', 'passes': [{'steps': 12, 'sampler': 'lcm', 'noise': True, 's_noise': -1}]}, 'Noise amount of the first pass', 's_noise'),
    ({'sigmas': [1.0, 1.0] + [0.0] * 11}, 'Noise curve', 'sigmas'),
])
def test_structured_diagnostic_survives_to_public_boundary(controls, words, raw):
    api = load_repository_plugin_api()
    with pytest.raises(api._h3c_module.H3ConditioningError) as caught:
        api._h3c_module.validate_args(FRAMES, _scalars(**controls))
    exc = caught.value
    assert isinstance(exc.diagnostic, dict)
    assert raw in exc.diagnostic['detail']
    assert words in exc.diagnostic['message']
    public = api._v4_exception(exc)
    assert words in public['error']
    for token in ('passes[', 's_noise', 'sigmas['):
        assert token not in public['error']
