"""Campaigns: a user-entered offer, audience, angles and rules that drive a find -> deck -> write run.
Offline: no network, no keys. Run with `uv run python -m unittest -v`."""

import os
import tempfile
import unittest
import uuid
from unittest import mock

os.environ["LEADSMITH_HOME"] = tempfile.mkdtemp(prefix="leadsmith-campaigns-")

from leadsmith import brain, campaigns, dashboard, db, engines, jobs, server  # noqa: E402

# A campaign about something unrelated to any one business: nothing in the code may assume what is sold.
FULL = {
    "offer": "We fit missing teeth with same-day implants at a fixed price.",
    "audience": "Independent dental clinics in Leeds that advertise a waiting list.",
    "count": 7,
    "angles": [
        {"name": "Waiting list", "fits": "the clinic shows a long wait", "subject": "your [clinic] waiting list",
         "body": "Hi [First Name],\n\nSaw the [specific detail] on your booking page.\n\nWould a same-day option help?"},
        {"name": "New dentist", "fits": "a new dentist just joined", "subject": "welcome [Dentist]",
         "body": "Hi [First Name],\n\nCongrats on [Dentist] joining."},
    ],
    "follow_ups": [{"name": "A new detail", "body": "Hi [First Name],\n\nOne more idea about [specific topic].", "wait_days": 4}],
    "proof": ["We placed 120 implants at Oak Dental in 2025."],
    "asks": ["Want a price sheet for your waiting-list patients?"],
    "avoid_subjects": ["Quick question", "Partnership"],
    "rules": "Never mention prices in the first email.",
}


def make(name="Implants", cfg=None):
    return campaigns.create(f"{name} {uuid.uuid4().hex[:4]}", FULL if cfg is None else cfg)


class NormalizeTests(unittest.TestCase):
    def test_fields_are_trimmed_capped_and_lists_read_one_per_line(self):
        cfg = campaigns.normalize({
            "offer": "  An offer.  ", "count": "999", "junk": "dropped",
            "angles": [{"name": "", "subject": "S", "body": "B"}] + [{"name": f"a{i}", "subject": "x", "body": "y"} for i in range(9)],
            "follow_ups": [{"body": "f1"}, {"body": "f2", "wait_days": "5"}, {"body": "f3"}],
            "proof": "- one\n* two\n\none\n", "avoid_subjects": ["Hello"]})
        self.assertEqual(cfg["offer"], "An offer.")
        self.assertEqual(cfg["count"], 100)
        self.assertNotIn("junk", cfg)
        self.assertEqual(len(cfg["angles"]), campaigns.MAX_ANGLES)
        self.assertEqual(cfg["angles"][0]["name"], "Angle 1")
        self.assertEqual(len(cfg["follow_ups"]), 2)                       # email 1 plus two follow-ups
        self.assertEqual([f["wait_days"] for f in cfg["follow_ups"]], [3, 5])  # the default, then what was given
        self.assertEqual(cfg["proof"], ["one", "two"])                    # bullets dropped, duplicates removed

    def test_garbage_in_gives_an_empty_campaign_not_an_error(self):
        for raw in (None, "text", [], {"angles": "nope", "follow_ups": 5, "count": "x"}):
            cfg = campaigns.normalize(raw)
            self.assertEqual((cfg["angles"], cfg["follow_ups"], cfg["count"]), ([], [], 10))

    def test_what_is_missing_before_launch_is_said_in_plain_words(self):
        self.assertEqual(len(campaigns.problems("", campaigns.normalize({}))), 4)
        self.assertEqual(campaigns.problems("Name", campaigns.normalize(FULL)), [])
        no_body = campaigns.normalize({**FULL, "angles": [{"name": "x", "subject": "only a subject"}]})
        self.assertIn("subject and a body", " ".join(campaigns.problems("Name", no_body)))


class PlaybookTests(unittest.TestCase):
    def test_the_writer_gets_the_users_own_words_and_nothing_else(self):
        text = campaigns.playbook(make())
        for expected in ("same-day implants", "your [clinic] waiting list", "Waiting list", "the clinic shows a long wait",
                         "We placed 120 implants at Oak Dental", "Quick question", "Never mention prices",
                         "send_after_days=4", "angle=\"<the angle's name exactly>\"", "Want a price sheet"):
            self.assertIn(expected, text)
        for built_in in ("founder", "video", "avatar", "SaaS"):    # nothing about any one business is built in
            self.assertNotIn(built_in, text)

    def test_with_no_proof_the_writer_is_told_to_claim_none(self):
        text = campaigns.playbook(make(cfg={**FULL, "proof": []}))
        self.assertIn("NO approved proof", text)
        self.assertNotIn("Oak Dental", text)

    def test_deck_builders_get_only_the_offer_and_proof(self):
        text = campaigns.playbook(make(), "deck")
        self.assertIn("same-day implants", text)
        self.assertIn("Oak Dental", text)
        self.assertNotIn("Waiting list", text)
        self.assertNotIn("Quick question", text)

    def test_avoided_subjects_are_found_case_insensitively(self):
        c = make()
        self.assertEqual(campaigns.subject_problem(c, "A QUICK QUESTION for you"), "Quick question")
        self.assertIsNone(campaigns.subject_problem(c, "your waiting list"))
        self.assertIsNone(campaigns.subject_problem(None, "Quick question"))


class ApiTests(unittest.TestCase):
    def setUp(self):
        from starlette.testclient import TestClient

        self.c = TestClient(dashboard.create_app(4600), base_url="http://127.0.0.1:4600", headers={"X-Leadsmith-Client": "1"})
        dashboard._connected["engine"] = None

    def tearDown(self):
        dashboard._connected["engine"] = None

    def test_create_edit_duplicate_and_delete(self):
        made = self.c.post("/api/campaigns", json={"name": "Spring push"}).json()
        self.assertEqual(made["status"], "draft")
        self.assertGreater(len(made["problems"]), 0)
        cid = made["id"]
        saved = self.c.put(f"/api/campaigns/{cid}", json={"name": "Spring push 2", "config": FULL}).json()
        self.assertEqual(saved["name"], "Spring push 2")
        self.assertEqual(saved["problems"], [])
        self.assertEqual(saved["config"]["angles"][0]["name"], "Waiting list")
        copy = self.c.post(f"/api/campaigns/{cid}/duplicate").json()
        self.assertEqual(copy["name"], "Spring push 2 (copy)")
        self.assertEqual(copy["config"]["offer"], FULL["offer"])
        self.assertIn(cid, [x["id"] for x in self.c.get("/api/campaigns").json()["campaigns"]])
        self.assertEqual(self.c.delete(f"/api/campaigns/{cid}").status_code, 200)
        self.assertEqual(self.c.get(f"/api/campaigns/{cid}").status_code, 404)

    def test_a_campaign_needs_a_name(self):
        self.assertEqual(self.c.post("/api/campaigns", json={"name": "  "}).status_code, 400)

    def test_launch_says_what_is_missing_and_that_an_agent_is_needed(self):
        empty = self.c.post("/api/campaigns", json={"name": "Empty"}).json()
        r = self.c.post(f"/api/campaigns/{empty['id']}/launch", json={})
        self.assertEqual(r.status_code, 400)
        self.assertIn("offering", r.json()["error"])
        ready = make()
        r = self.c.post(f"/api/campaigns/{ready['id']}/launch", json={})
        self.assertEqual(r.status_code, 409)  # no agent connected
        self.assertEqual(campaigns.get(ready["id"])["status"], "draft")

    def test_launch_starts_a_find_run_for_the_campaign(self):
        ready = make()
        dashboard._connected["engine"] = {"key": "claude"}
        with mock.patch.object(jobs, "start", return_value={"id": 5, "title": "Find 3"}) as start:
            r = self.c.post(f"/api/campaigns/{ready['id']}/launch", json={"count": 3}).json()
        kind, params = start.call_args.args[0], start.call_args.args[1]
        self.assertEqual((kind, params["count"], params["campaign_id"]), ("find_buyers", 3, ready["id"]))
        self.assertIn("Independent dental clinics in Leeds", params["focus"])
        self.assertIn("same-day implants", params["focus"])
        self.assertEqual(r["count"], 3)
        self.assertEqual(campaigns.get(ready["id"])["status"], "launched")

    def test_the_agents_suggestion_is_kept_for_review_and_can_be_discarded(self):
        c = make(cfg={})
        out = server.campaign_propose(c["id"], {"offer": "From a document", "angles": [{"subject": "S", "body": "B"}],
                                                "proof": ["A fact"]})
        self.assertEqual((out["suggested"], out["angles"], out["proof"]), (True, 1, 1))
        view = self.c.get(f"/api/campaigns/{c['id']}").json()
        self.assertEqual(view["proposal"]["offer"], "From a document")
        self.assertEqual(view["config"]["offer"], "")          # the form itself is untouched until the user uses it
        self.assertEqual(self.c.delete(f"/api/campaigns/{c['id']}/proposal").status_code, 200)
        self.assertIsNone(self.c.get(f"/api/campaigns/{c['id']}").json()["proposal"])
        self.assertIn("error", server.campaign_propose(999999, {"offer": "x"}))

    def test_fill_needs_a_document_and_gives_the_agent_only_the_suggest_tool(self):
        c = make(cfg={})
        with self.assertRaises(ValueError):
            jobs._fmt("campaign", {"campaign_id": c["id"], "document": "too short"})
        title, prompt = jobs._fmt("campaign", {"campaign_id": c["id"], "document": "Our offer is X. " * 10})
        self.assertIn(f"campaign_id={c['id']}", prompt)
        self.assertIn("Never add facts", prompt)
        self.assertEqual(server.SCOPES["campaign"], {"leadsmith_status", "campaign_propose"})
        dashboard._connected["engine"] = {"key": "claude"}
        with mock.patch.object(jobs, "start", return_value={"id": 9}) as start:
            self.c.post(f"/api/campaigns/{c['id']}/fill", json={"document": "x" * 80})
        self.assertEqual(start.call_args.args[0], "campaign")


class RunIntegrationTests(unittest.TestCase):
    def accounts(self, campaign_id=None):
        domains = []
        for _ in range(2):
            d = f"clinic-{uuid.uuid4().hex[:6]}.co.uk"
            db.upsert_account(d, name=d.split(".")[0].title())
            domains.append(d)
        return domains

    def test_leads_a_campaign_search_saved_join_it_and_the_writer_follows_its_playbook(self):
        c = make()
        prompt = "Find 2 new accounts, following the find-buyers workflow.\nFocus from the user: " + campaigns.brief(c["name"], c["config"])
        stages = jobs._find_chain("Find 2", prompt, engines.ENGINES["claude"], c["id"])
        write = next(s for s in stages if s.kind == "write")
        domains = self.accounts()
        title, text = write.build(domains, "")
        with db.connect() as conn:
            tagged = [r[0] for r in conn.execute(
                f"SELECT campaign_id FROM accounts WHERE domain IN ({','.join('?' * len(domains))})", domains)]
        self.assertEqual(tagged, [c["id"]] * 2)
        self.assertIn("same-day implants", text)
        self.assertIn("Waiting list", text)                   # the angles reach the writer
        self.assertNotIn("(from company.md's Offers)", text)  # the profile's offer doesn't compete with the campaign's
        deck = jobs._campaign_line(domains, "deck")
        self.assertIn("Oak Dental", deck)
        self.assertNotIn("Waiting list", deck)

    def test_a_lead_keeps_the_campaign_it_was_first_found_for(self):
        first, second = make(), make()
        (domain,) = self.accounts()[:1]
        self.assertEqual(campaigns.tag([domain], first["id"]), 1)
        self.assertEqual(campaigns.tag([domain], second["id"]), 0)
        self.assertEqual(db.dossier(domain)["campaign_id"], first["id"])

    def test_an_untagged_lead_gets_no_campaign_text(self):
        (domain,) = self.accounts()[:1]
        self.assertEqual(jobs._campaign_line([domain]), "")

    def test_the_email_check_uses_the_campaigns_offer(self):
        c = make()
        (domain,) = self.accounts()[:1]
        campaigns.tag([domain], c["id"])
        offer = brain.account_offer(db.dossier(domain))
        self.assertTrue(brain.pitches("Would same-day implants help your patients?", offer))
        self.assertFalse(brain.pitches("Would a new website help your clinic?", offer))


class DraftTests(unittest.TestCase):
    def setUp(self):
        self.c = make()
        self.domain = f"drafts-{uuid.uuid4().hex[:6]}.co.uk"
        db.upsert_account(self.domain, name="Drafts Clinic")
        campaigns.tag([self.domain], self.c["id"])
        self.contact, _ = db.upsert_contact(self.domain, first_name="Sam", email=f"sam@{self.domain}", email_status="public")

    def save(self, subject, **kw):
        return server.save_draft(self.contact["id"], 1, "Hi Sam,\n\nSaw the long wait on your booking page. Would same-day implants help?",
                                 subject, **kw)

    def tags(self, draft_id):
        import json

        with db.connect() as conn:
            return json.loads(conn.execute("SELECT tags FROM drafts WHERE id = ?", (draft_id,)).fetchone()[0])

    def test_a_subject_the_campaign_avoids_fails_the_check(self):
        out = self.save("Quick question about Drafts Clinic")
        self.assertFalse(out["lint"]["ok"])
        self.assertIn("subject", [i["rule"] for i in out["lint"]["issues"]])
        ok = self.save("Drafts Clinic waiting list")
        self.assertNotIn("subject", [i["rule"] for i in ok["lint"]["issues"]])

    def test_the_angle_is_recorded_for_the_results(self):
        out = self.save("Drafts Clinic waiting list", angle="Waiting list")
        self.assertEqual(self.tags(out["draft_id"])["angle"], "Waiting list")

    def test_results_are_broken_down_by_angle_and_replies_count_but_auto_answers_do_not(self):
        out = self.save("Drafts Clinic waiting list", angle="Waiting list")
        with db.connect() as conn:
            conn.execute("UPDATE drafts SET status = 'sent', sent_at = ? WHERE id = ?", (db.now(), out["draft_id"]))
            conn.execute("UPDATE contacts SET status = 'replied', reply_kind = 'reply' WHERE id = ?", (self.contact["id"],))
        s = campaigns.stats(self.c["id"])
        self.assertEqual((s["leads"], s["sent"], s["replied"]), (1, 1, 1))
        self.assertEqual(s["by_angle"], [{"angle": "Waiting list", "sent": 1, "replied": 1}])
        with db.connect() as conn:
            conn.execute("UPDATE contacts SET reply_kind = 'auto' WHERE id = ?", (self.contact["id"],))
        self.assertEqual(campaigns.stats(self.c["id"])["replied"], 0)

    def test_deleting_a_campaign_keeps_its_leads(self):
        campaigns.delete(self.c["id"])
        self.assertIsNone(db.dossier(self.domain)["campaign_id"])


if __name__ == "__main__":
    unittest.main()
