"""gltest Studio Mode tests for contract/verdict_escrow.py.

Studio Mode deploys to a real GenLayer Studio / Studionet via RPC and
exercises multi-validator consensus. It is opt-in so plain ``pytest`` runs
stay offline:

    pip install genlayer-test
    gltest tests/gltest/test_verdict_escrow_studio.py --network studionet -v
    # or: GLTEST_STUDIO=1 gltest tests/gltest/ --network studionet

Note: judge() fetches live evidence and calls a real LLM on Studionet, so
the lifecycle test asserts state transitions and score range, not an exact
score. Exact-score assertions live in the Direct Mode tests.
"""

import json
import os

import pytest

pytestmark = pytest.mark.skipif(
    os.environ.get("GLTEST_STUDIO") != "1",
    reason="Studio Mode is opt-in: set GLTEST_STUDIO=1 and run via gltest CLI",
)

RUBRIC = json.dumps([
    {"name": "Functionality", "description": "All specified features work",
     "weight": 60},
    {"name": "Documentation", "description": "Usage is documented",
     "weight": 40},
])
EVIDENCE = json.dumps(["https://github.com/genlayerlabs/genlayer-js"])


def deploy():
    from gltest import get_contract_factory
    return get_contract_factory("VerdictEscrow").deploy()


def test_deploy_and_views():
    from gltest.assertions import tx_execution_succeeded  # noqa: F401
    contract = deploy()
    stats = json.loads(contract.get_platform_stats().call())
    assert stats["agreements"] == 0
    config = json.loads(contract.get_config().call())
    assert config["appeal_bond_percent"] == 5


def test_lifecycle_on_studionet(accounts):
    from gltest.assertions import tx_execution_succeeded

    contract = deploy()
    client, freelancer = accounts[0], accounts[1]

    receipt = contract.create_agreement(
        args=[str(freelancer.address), "Build the API",
              "Freelance agreement for the public API project."],
        account=client).transact()
    assert tx_execution_succeeded(receipt)

    receipt = contract.add_milestone(
        args=[1, "Pagination",
              "Implement cursor pagination on every list endpoint.",
              1000, RUBRIC],
        account=client).transact()
    assert tx_execution_succeeded(receipt)

    receipt = contract.fund_milestone(
        args=[1], account=client).transact(value=1000)
    assert tx_execution_succeeded(receipt)

    receipt = contract.submit_evidence(
        args=[1, EVIDENCE, "Evidence repository for the delivery."],
        account=freelancer).transact()
    assert tx_execution_succeeded(receipt)

    receipt = contract.judge(args=[1], account=client).transact()
    assert tx_execution_succeeded(receipt)

    record = json.loads(contract.get_milestone(args=[1]).call())
    assert record["status"] == "judged"
    assert 0 <= record["score"] <= 100

    for party in (client, freelancer):
        receipt = contract.accept_verdict(
            args=[1], account=party).transact()
        assert tx_execution_succeeded(receipt)

    receipt = contract.finalize(args=[1], account=client).transact()
    assert tx_execution_succeeded(receipt)
    record = json.loads(contract.get_milestone(args=[1]).call())
    assert record["status"] == "settled"
    assert int(record["paid"]) + int(record["refunded"]) == 1000
