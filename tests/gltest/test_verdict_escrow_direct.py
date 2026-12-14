"""gltest Direct Mode tests for contract/verdict_escrow.py.

Direct Mode runs the Intelligent Contract in-memory: no Studio, no Docker,
no network. Web renders and LLM replies are mocked with cheatcodes, and the
validator equivalence function can be exercised via ``run_validator()``.

Run from the project root (Python >= 3.12):

    pip install genlayer-test
    pytest tests/gltest/test_verdict_escrow_direct.py -v
"""

import json

import pytest

CONTRACT = "contract/verdict_escrow.py"
RUBRIC = json.dumps([
    {"name": "Functionality", "description": "All specified features work",
     "weight": 60},
    {"name": "Documentation", "description": "Usage is documented",
     "weight": 40},
])
EVIDENCE = json.dumps(["https://github.com/example/project/pull/1"])
SPEC = "Implement cursor pagination on every list endpoint."


@pytest.fixture
def escrow(direct_deploy):
    return direct_deploy(CONTRACT)


def make_milestone(vm, escrow, client, freelancer, amount=1000):
    vm.sender = client
    vm.value = 0
    agreement_id = escrow.create_agreement(
        str(freelancer), "Build the API",
        "Freelance agreement for the public API project.")
    milestone_id = escrow.add_milestone(
        agreement_id, "Pagination", SPEC, amount, RUBRIC)
    return agreement_id, milestone_id


def funded(vm, escrow, client, freelancer, amount=1000):
    agreement_id, milestone_id = make_milestone(
        vm, escrow, client, freelancer, amount)
    vm.sender = client
    vm.value = amount
    escrow.fund_milestone(milestone_id)
    vm.value = 0
    return agreement_id, milestone_id


def submitted(vm, escrow, client, freelancer, amount=1000):
    agreement_id, milestone_id = funded(
        vm, escrow, client, freelancer, amount)
    vm.sender = freelancer
    escrow.submit_evidence(
        milestone_id, EVIDENCE, "PR implements pagination.")
    return agreement_id, milestone_id


def mock_jury(vm, scores, reason="Evidence supports the score."):
    vm.mock_web(r"github\.com/example/project",
                {"status": 200,
                 "body": "Pagination implemented and documented."})
    vm.mock_llm(r"impartial escrow judge",
                json.dumps({"scores": scores, "reason": reason}))


def milestone(escrow, milestone_id):
    return json.loads(escrow.get_milestone(milestone_id))


def test_deploy_defaults_and_config(escrow):
    stats = json.loads(escrow.get_platform_stats())
    assert stats["agreements"] == 0
    assert stats["milestones"] == 0
    config = json.loads(escrow.get_config())
    assert config["appeal_bond_percent"] == 5
    preview = json.loads(escrow.preview_payout(1000, 86))
    assert preview["paid"] == "860"
    assert preview["refunded"] == "140"


def test_full_lifecycle_proportional_payout(
        direct_vm, escrow, direct_alice, direct_bob, direct_charlie):
    client, freelancer = direct_alice, direct_bob
    agreement_id, milestone_id = submitted(
        direct_vm, escrow, client, freelancer)

    mock_jury(direct_vm, [90, 80])  # weighted 86
    direct_vm.sender = direct_charlie  # anyone may trigger judging
    escrow.judge(milestone_id)

    record = milestone(escrow, milestone_id)
    assert record["status"] == "judged"
    assert record["score"] == 86
    assert record["tier"] == "accepted"

    # Validator independently re-scores and accepts the leader.
    assert direct_vm.run_validator() is True

    direct_vm.sender = client
    escrow.accept_verdict(milestone_id)
    direct_vm.sender = freelancer
    escrow.accept_verdict(milestone_id)
    direct_vm.sender = direct_charlie
    escrow.finalize(milestone_id)

    record = milestone(escrow, milestone_id)
    assert (record["status"], record["paid"], record["refunded"]) == \
        ("settled", "860", "140")
    agreement = json.loads(escrow.get_agreement(agreement_id))
    assert agreement["status"] == "completed"
    rep = json.loads(escrow.get_reputation(str(freelancer)))
    assert rep["as_freelancer"]["settled"] == 1
    assert rep["as_freelancer"]["average_score"] == 86

    with direct_vm.expect_revert():
        escrow.finalize(milestone_id)  # no double settlement


def test_validator_rejects_disagreeing_leader(
        direct_vm, escrow, direct_alice, direct_bob):
    _, milestone_id = submitted(direct_vm, escrow, direct_alice, direct_bob)
    mock_jury(direct_vm, [90, 80])
    escrow.judge(milestone_id)

    # Validator sees weak evidence and scores far below the leader.
    direct_vm.clear_mocks()
    mock_jury(direct_vm, [10, 10])
    assert direct_vm.run_validator() is False


def test_access_control_and_exact_funding(
        direct_vm, escrow, direct_alice, direct_bob, direct_charlie):
    client, freelancer, stranger = direct_alice, direct_bob, direct_charlie
    _, milestone_id = make_milestone(
        direct_vm, escrow, client, freelancer)

    direct_vm.sender = stranger
    direct_vm.value = 1000
    with direct_vm.expect_revert("only the client can fund"):
        escrow.fund_milestone(milestone_id)

    direct_vm.sender = client
    direct_vm.value = 999
    with direct_vm.expect_revert("exactly"):
        escrow.fund_milestone(milestone_id)

    direct_vm.value = 1000
    escrow.fund_milestone(milestone_id)
    direct_vm.value = 0

    direct_vm.sender = client  # client cannot submit freelancer evidence
    with direct_vm.expect_revert("only the freelancer"):
        escrow.submit_evidence(milestone_id, EVIDENCE, "note")


def test_cancel_refunds_before_submission_only(
        direct_vm, escrow, direct_alice, direct_bob):
    _, milestone_id = funded(direct_vm, escrow, direct_alice, direct_bob)
    direct_vm.sender = direct_alice
    escrow.cancel_milestone(milestone_id)
    record = milestone(escrow, milestone_id)
    assert record["status"] == "cancelled"
    assert record["refunded"] == "1000"

    _, milestone_id = submitted(direct_vm, escrow, direct_alice, direct_bob)
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("cannot cancel after"):
        escrow.cancel_milestone(milestone_id)


def test_appeal_bond_and_rejudge(
        direct_vm, escrow, direct_alice, direct_bob, direct_charlie):
    client, freelancer = direct_alice, direct_bob
    _, milestone_id = submitted(direct_vm, escrow, client, freelancer)
    mock_jury(direct_vm, [50, 50])  # score 50
    direct_vm.sender = direct_charlie
    escrow.judge(milestone_id)

    # Finalize is blocked while the appeal window is open.
    with direct_vm.expect_revert("appeal window still open"):
        escrow.finalize(milestone_id)

    # Freelancer appeals with the exact 5% bond (50 of 1000).
    direct_vm.sender = freelancer
    direct_vm.value = 49
    with direct_vm.expect_revert("appeal bond must be exactly"):
        escrow.appeal(milestone_id, "Docs criterion was under-scored.")
    direct_vm.value = 50
    escrow.appeal(milestone_id, "Docs criterion was under-scored.")
    direct_vm.value = 0

    direct_vm.clear_mocks()
    mock_jury(direct_vm, [90, 90])  # fresh jury: score 90, appeal succeeds
    direct_vm.sender = direct_charlie
    escrow.rejudge(milestone_id)
    escrow.finalize(milestone_id)

    record = milestone(escrow, milestone_id)
    assert record["status"] == "settled"
    assert record["score"] == 90
    assert record["paid"] == "900"
    assert record["appeal_succeeded"] is True


def test_pause_blocks_new_work_but_not_cancel(
        direct_vm, escrow, direct_alice, direct_bob, direct_owner):
    _, milestone_id = funded(direct_vm, escrow, direct_alice, direct_bob)

    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("only owner can pause"):
        escrow.pause()

    direct_vm.sender = direct_owner
    escrow.pause()
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("paused"):
        escrow.create_agreement(
            str(direct_bob), "New work", "Another freelance agreement.")
    # Cancelling (funds back to client) still works while paused.
    escrow.cancel_milestone(milestone_id)
    assert milestone(escrow, milestone_id)["status"] == "cancelled"

    direct_vm.sender = direct_owner
    escrow.unpause()


def test_rubric_validation(direct_vm, escrow, direct_alice, direct_bob):
    direct_vm.sender = direct_alice
    agreement_id = escrow.create_agreement(
        str(direct_bob), "Build the API",
        "Freelance agreement for the public API project.")
    bad_weights = json.dumps([
        {"name": "A", "description": "first", "weight": 60},
        {"name": "B", "description": "second", "weight": 30},
    ])  # sums to 90, not 100
    with direct_vm.expect_revert():
        escrow.add_milestone(
            agreement_id, "Pagination", SPEC, 1000, bad_weights)
