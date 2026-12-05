from tests.backend import test_image_ready_collect as rc


class TestOldSelection(rc.ReadyCollectTests):
    def test_old_owned_ready_is_collected_beyond_recent_window(self):
        old = self.rendered_not_collected(self.project_scope)
        foreign = self.rendered_not_collected(rc.SCRATCH)
        store = self.handoff(self.project_scope).producer_jobs()
        snapshots = [store.get_job(old)['request_snapshot'], store.get_job(foreign)['request_snapshot']]
        connection = store._connect()
        try:
            connection.execute('BEGIN IMMEDIATE')
            for i in range(201):
                key = f'window-{i}'
                store._insert_job(connection, store._make_job(key, key, snapshots[i % 2]))
            connection.execute('COMMIT')
        finally:
            connection.close()
        self.assertNotIn(old, [row['image_producer_job_id'] for row in store.list_recent(limit=200)])
        self.listed(self.project_scope)
        self.assertEqual(self.ledger_state(self.project_scope, old)['state'], 'published')
        self.assertEqual(self.ledger_state(rc.SCRATCH, foreign)['state'], 'ready')


for _name in dir(rc.ReadyCollectTests):
    if _name.startswith('test_') and _name not in TestOldSelection.__dict__:
        setattr(TestOldSelection, _name, None)
