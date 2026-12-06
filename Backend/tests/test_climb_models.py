"""How the rank chart picks its lines, on hand-made score tables."""

from app.analytics.explore import _pick_challenger

TEN = {f"c{j}": 100.0 - j for j in range(10)}  # c0 = 100 ... c9 = 91


def test_a_strong_newcomer_gets_in_low_and_the_weakest_line_makes_room():
    month2 = TEN | {"new": 156.0}  # truly #1, but x0.6 in its first month = 93.6
    picks = _pick_challenger([TEN, month2], 10)
    assert picks[0] == list(TEN)
    assert picks[1].index("new") == 7  # shown at #8, between c6 (94) and c7 (93)
    assert "c9" not in picks[1]
    # a month later it is on the chart, so it counts in full and leads
    assert _pick_challenger([TEN, month2, month2], 10)[2][0] == "new"


def test_a_newcomer_needs_a_clear_margin():
    # 140 x 0.6 = 84 is below every line on the chart, though 140 beats them all
    assert "new" not in _pick_challenger([TEN, TEN | {"new": 140.0}], 10)[1]


def test_a_line_you_stop_playing_drops_off_at_once():
    stale = TEN | {"c9": 0.5, "x": 60.0}  # x: a first-timer, 60 x 0.6 = 36 > 0.5
    assert _pick_challenger([TEN, stale], 10)[1][-1] == "x"


def test_an_artist_coming_back_gets_a_smaller_cut_than_a_newcomer():
    out = TEN | {"c9": 1.0, "x": 60.0}  # c9 leaves the chart for x
    back = TEN | {"c9": 121.0, "x": 60.0}  # c9 is back: 121 x 0.8 = 96.8, not 72.6
    assert _pick_challenger([TEN, out, back], 10)[2].index("c9") == 4


def test_ties_break_by_key():
    assert _pick_challenger([{"b": 1.0, "a": 1.0}], 1) == [["a"]]
