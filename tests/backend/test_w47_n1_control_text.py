"""Public H3 control refusals use structured messages on direct and waiting paths."""
from unittest import mock
from tests.backend.test_w46_queue_video_line import LineRouteFixture


class TestControlRefusals(LineRouteFixture):
    def test_waiting_admission_uses_public_diagnostic(self):
        self.submit('cr-diagnostic-active')
        exc = self.api._h3k_module.H3ControlError('passes[0].s_noise must be from 0 to 64')
        with mock.patch.object(self.api, '_v4_identity_args', side_effect=exc):
            result = self.submit('cr-diagnostic-wait')
        self.assertIn(exc.diagnostic['message'], result['error'])
        self.assertNotIn('s_noise', str(result))

    def test_direct_preparation_uses_public_diagnostic(self):
        exc = self.api._h3k_module.H3ControlError('passes[0].s_noise must be from 0 to 64')
        async def fail(_request):
            raise exc
        with mock.patch.object(self.api, '_h3_is_conditioning', return_value=True), \
             mock.patch.object(self.api, '_h3_prepare_fresh', fail):
            result = self.submit('cr-diagnostic-direct')
        self.assertIn(exc.diagnostic['message'], result['error'])
        self.assertNotIn('s_noise', str(result))
