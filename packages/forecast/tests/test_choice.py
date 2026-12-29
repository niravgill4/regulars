"""Hand-computed values for the rules in build prompt 5.4 and 5.8 (10.4)."""
import math
from datetime import date

import numpy as np
import pytest

from regulars_forecast import model


def test_utility_adds_every_term():
    # -2 + 2*0.5 + 1*0.8 - 0.5*0.10 - 0.1*(6-1) + 0.3*1 + 0.4*0.5 - 0.02*10 = -0.45
    u = model.utility(b0=-2.0, a=2.0, location_affinity=0.5, t=1.0, schedule_affinity=0.8,
                      p=0.5, price_index=0.10, w=0.1, precip_mm=6.0, rain_threshold_mm=1.0,
                      e=0.3, event=1, loyalty=0.4, habit=0.5, d=0.02, drive_minutes=10)
    assert u == pytest.approx(-0.45)


def test_rain_below_the_threshold_costs_nothing():
    assert model.rain_penalty(w=0.4, precip_mm=0.9, threshold_mm=1.0) == 0.0
    assert model.rain_penalty(w=0.4, precip_mm=3.5, threshold_mm=1.0) == pytest.approx(1.0)


def test_one_location_is_a_logistic_choice():
    p = model.choice_probabilities(np.array([math.log(3.0)]))
    assert p[0] == pytest.approx(0.75)


def test_two_locations_share_one_outside_option():
    # exp(u) = 1 and 2, outside = 1, so 1/4 and 2/4.
    p = model.choice_probabilities(np.array([0.0, math.log(2.0)]))
    assert p == pytest.approx([0.25, 0.5])


def test_huge_utilities_do_not_overflow():
    p = model.choice_probabilities(np.array([800.0, 800.0]))
    assert p == pytest.approx([0.5, 0.5])


def test_habit_halves_after_one_half_life():
    assert model.habit_decay(0.8, days=30, half_life_days=30) == pytest.approx(0.4)


def test_habit_moves_toward_one_by_the_visit_chance():
    assert model.habit_update(0.4, 0.25) == pytest.approx(0.55)


def test_move_stop_carries_part_of_the_old_affinity():
    # 70% of the old 0.6 plus 30% of the typical 0.2 = 0.48
    assert model.carry_over(old=0.6, typical_new=0.2, carryover=0.7) == pytest.approx(0.48)


def test_daypart_and_slot_key():
    assert model.slot_key(date(2026, 7, 2), "11:30") == "Thu:lunch"
    assert model.slot_key(date(2026, 7, 4), "17:00") == "Sat:evening"
    assert model.slot_key(date(2026, 7, 4), None) == "Sat:lunch"
