"""The website's product world: built from the simulator, no answers exported, and no scores baked in. The trained
mule-score model goes out as weights (mule-model.json); the website scores every account itself."""
import pytest

from scalpel_sim.product import _build, model_export


@pytest.fixture(scope="module")
def built():
    out, model = _build()  # raises if any answer key (role, mule, campaign...) is in the output
    return out, model_export(model, out)


def test_product_world_has_cases_phones_and_no_answers(built):
    w, m = built
    assert len(w["complaints"]) >= 50
    assert max(len(r["sims"]) for r in w["rigs"]) == 47
    assert all(c["shownCaller"] != c["realSim"] for c in w["calls"] if c["shownCaller"].startswith("+91 1600"))
    assert all(a["opening"] >= 0 for a in w["accounts"])
    # Nothing the model says is written into the world: the website works it out.
    assert all("score" not in a and "signals" not in a for a in w["accounts"])
    assert m["check"] and all(len(x["reasons"]) <= 3 for x in m["check"].values())


def test_the_exported_model_is_the_numbers_the_website_runs(built):
    _, m = built
    k = len(m["features"])
    assert k == 17 and m["classes"] == ["mule", "normal", "shield"]
    assert len(m["mean"]) == len(m["scale"]) == len(m["means"]) == k
    assert len(m["coef"]) == 3 and all(len(row) == k for row in m["coef"]) and len(m["intercept"]) == 3
    assert m["calibration"]["a"] > 0  # calibration keeps the model's order


def test_every_score_explains_itself_with_five_true_clues(built):
    _, m = built
    for x in m["check"].values():
        why = x["why"]
        assert len(why) == 5
        assert all(isinstance(c["clue"], str) and isinstance(c["push"], float) for c in why)
        assert [abs(c["push"]) for c in why] == sorted((abs(c["push"]) for c in why), reverse=True)
    # a yes/no clue is never phrased as present when it isn't: no account without call forwarding says it is on
    for x in m["check"].values():
        if "CALL_FORWARDING_ACTIVE" not in x["signals"]:
            assert not any(c["clue"] == "Call forwarding is switched on" for c in x["why"])
