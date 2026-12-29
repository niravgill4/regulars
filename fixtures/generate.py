#!/usr/bin/env python3
"""Deterministic synthetic fixtures for three invented food-truck vendors.

Standard library only. `python3 -I generate.py` rewrites every fixture file.
`python3 -I generate.py --check` regenerates in memory and exits 1 when any
committed file differs from the generated output, else exits 0.
"""
import csv
import hashlib
import io
import json
import math
import os
import random
import sys
import uuid
from datetime import date, timedelta

GENERATOR_VERSION = 1
NAMESPACE = uuid.UUID("9d2f4c1a-6b7e-5a3d-8f0c-2e4b9a1d7c65")
HERE = os.path.dirname(os.path.abspath(__file__))
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
DAYPARTS = ["lunch", "evening"]
HOLIDAYS = {date(2026, 7, 4), date(2026, 9, 7), date(2026, 11, 26), date(2026, 12, 25)}
RAIN_PROB = 0.25
RAIN_MEAN_MM = 6.0
PRICE_CHANGE = 0
CSV_HEADER = [
    "id", "truck_id", "location_id", "date", "start_time", "end_time",
    "gross_sales_cents", "transactions_count", "temp_c", "precip_mm", "wind_kph",
    "condition", "event_flag", "sold_out_at", "cancelled", "cancel_reason",
]


def uid(*parts):
    return str(uuid.uuid5(NAMESPACE, "/".join(parts)))


def loc(name, address, lat, lng, typ, permit, start, end, aov):
    return {"name": name, "address": address, "lat": lat, "lng": lng, "type": typ,
            "permit_status": permit, "typical_start": start, "typical_end": end,
            "aov_cents": aov}


def full_schedule(partial):
    out = {f"{d}:{p}": 0.0 for d in DAYS for p in DAYPARTS}
    for key, value in partial.items():
        assert key in out, key
        out[key] = float(value)
    return out


def seg(N, b0, a, t, p, w, e, loyalty, hl, thr, loc_aff, sched):
    return {"N": N, "b0": b0, "a": a, "t": t, "p": p, "w": w, "e": e,
            "loyalty": loyalty, "hl": hl, "thr": thr, "loc": loc_aff, "sched": sched}


# ---------------------------------------------------------------- schedules

def office_schedule(spec, rng):
    slots = []
    d = spec["window_start"]
    while d <= spec["window_end"]:
        if d.weekday() < 5 and d not in HOLIDAYS:
            li = 0 if rng.random() < 0.55 else 1
            slots.append((d, li))
        d += timedelta(days=1)
    return slots


def brewery_schedule(spec, rng):
    # Thu..Sun, one stop per day: Thu/Fri evenings, Sat/Sun day or evening.
    choices = {3: [0, 1, 2], 4: [0, 2, 1], 5: [3, 0, 2], 6: [3, 1]}
    slots = []
    d = spec["window_start"]
    while d <= spec["window_end"]:
        if d.weekday() in choices:
            slots.append((d, rng.choice(choices[d.weekday()])))
        d += timedelta(days=1)
    return slots


def route_schedule(spec, rng):
    # Tue/Thu/Sat with a rotation through the six locations.
    days = []
    d = spec["window_start"]
    while d <= spec["window_end"]:
        if d.weekday() in (1, 3, 5):
            days.append(d)
        d += timedelta(days=1)
    return [(day, i % 6) for i, day in enumerate(days)]


# ---------------------------------------------------------------- vendors

def office_spec():
    return {
        "slug": "office-lunch",
        "name": "Lakeside Lunch Wagon",
        "timezone": "America/Chicago",
        "seed": 1101,
        "window_start": date(2026, 6, 29),
        "window_end": date(2026, 12, 27),
        "temp_mean": 10.0,
        "temp_amp": 14.0,
        "truck": {"name": "Truck 1", "capacity_per_hour": 30},
        "locations": [
            loc("Northwind Insurance Atrium", "77 Sample Row, Chicago, IL 60606",
                41.8817, -87.6360, "office", "yes", "11:00", "14:00", 1150),
            loc("Bluebird Analytics Lobby", "1200 Placeholder Ave, Chicago, IL 60607",
                41.8789, -87.6447, "office", "pending", "11:30", "13:30", 1250),
        ],
        "segments": {
            "office_worker": seg(120, -4.0, 2.0, 2.5, 0.25, 0.4, 0.0, 0.5, 30, 1.0,
                                 {0: 0.5, 1: 0.3},
                                 {"Mon:lunch": 0.7, "Tue:lunch": 0.9, "Wed:lunch": 1.0,
                                  "Thu:lunch": 0.9, "Fri:lunch": 0.6}),
            "loyal_local": seg(50, -3.0, 1.5, 0.8, 0.3, 0.1, 0.0, 0.4, 40, 1.0,
                               {0: 0.3, 1: 0.3},
                               {"Mon:lunch": 0.5, "Tue:lunch": 0.6, "Wed:lunch": 0.6,
                                "Thu:lunch": 0.6, "Fri:lunch": 0.5}),
            "occasional": seg(150, -4.5, 0.8, 0.6, 0.4, 0.05, 0.0, 0.1, 14, 2.0,
                              {0: 0.1, 1: 0.1},
                              {"Mon:lunch": 0.5, "Tue:lunch": 0.5, "Wed:lunch": 0.5,
                               "Thu:lunch": 0.5, "Fri:lunch": 0.5}),
        },
        "schedule": office_schedule,
    }


def brewery_spec():
    return {
        "slug": "brewery-event",
        "name": "Foothill Fork Food Truck",
        "timezone": "America/Denver",
        "seed": 2202,
        "window_start": date(2026, 6, 29),
        "window_end": date(2026, 12, 27),
        "temp_mean": 10.0,
        "temp_amp": 12.0,
        "truck": {"name": "Truck 1", "capacity_per_hour": 28},
        "locations": [
            loc("Tall Pine Brewing Taproom", "18 Invented Mill Rd, Denver, CO 80202",
                39.7522, -104.9961, "brewery", "yes", "17:00", "21:00", 1400),
            loc("Copper Hollow Brewhouse", "402 Fabricated Alley, Denver, CO 80205",
                39.7608, -104.9650, "brewery", "yes", "16:00", "21:00", 1300),
            loc("Mile High Night Market", "9 Sample Commons, Denver, CO 80211",
                39.7606, -105.0030, "event", "pending", "17:00", "22:00", 1500),
            loc("Platte Street Weekend Fair", "250 Made-Up Plaza, Denver, CO 80223",
                39.7230, -105.0038, "event", "yes", "11:00", "17:00", 1450),
        ],
        "segments": {
            "event_goer": seg(160, -4.0, 3.0, 3.0, 0.2, 0.12, 0.8, 0.3, 30, 3.0,
                              {0: 0.3, 1: 0.2, 2: 0.25, 3: 0.15},
                              {"Thu:evening": 0.5, "Fri:evening": 0.8, "Sat:evening": 1.0,
                               "Sun:evening": 0.5, "Sat:lunch": 0.9, "Sun:lunch": 0.9}),
            "loyal_local": seg(70, -2.5, 2.0, 1.0, 0.3, 0.08, 0.0, 0.5, 45, 3.0,
                               {0: 0.3, 1: 0.3},
                               {"Thu:evening": 0.5, "Fri:evening": 0.4, "Sat:evening": 0.6,
                                "Sat:lunch": 0.5, "Sun:lunch": 0.6}),
            "occasional": seg(150, -4.5, 1.0, 0.8, 0.4, 0.06, 0.2, 0.1, 20, 3.0,
                              {0: 0.15, 1: 0.15, 2: 0.15, 3: 0.15},
                              {"Thu:evening": 0.3, "Fri:evening": 0.4, "Sat:evening": 0.5,
                               "Sun:evening": 0.3, "Sat:lunch": 0.5, "Sun:lunch": 0.5}),
        },
        "schedule": brewery_schedule,
    }


def route_spec():
    return {
        "slug": "route-rotating",
        "name": "Rotating Rolls Co.",
        "timezone": "America/New_York",
        "seed": 3303,
        "window_start": date(2026, 11, 17),
        "window_end": date(2026, 12, 26),
        "temp_mean": 13.0,
        "temp_amp": 13.0,
        "truck": {"name": "Truck 1", "capacity_per_hour": 30},
        "locations": [
            loc("Harbor Street Corner", "1 Test Harbor St, New York, NY 10004",
                40.7033, -74.0170, "street", "yes", "11:00", "14:00", 1200),
            loc("Eastgate Elementary Staff Lot", "60 Fictional Pl, New York, NY 10009",
                40.7266, -73.9790, "school", "pending", "10:30", "13:00", 1150),
            loc("Fairview Medical Plaza", "300 Mock Ave, New York, NY 10010",
                40.7410, -73.9830, "hospital", "yes", "11:00", "14:00", 1350),
            loc("Maple Yard Construction Site", "88 Invented Ct, New York, NY 10011",
                40.7390, -74.0000, "construction", "pending", "07:00", "11:00", 1100),
            loc("Union Market Square", "5 Example Sq, New York, NY 10003",
                40.7322, -73.9897, "street", "yes", "15:30", "19:30", 1500),
            loc("Northgate Civic Center", "450 Sample Blvd, New York, NY 10022",
                40.7580, -73.9680, "other", "unknown", "11:30", "14:30", 1600),
        ],
        "segments": {
            "route_follower": seg(110, -2.2, 2.5, 1.0, 0.2, 0.08, 0.0, 0.15, 45, 2.0,
                                  {i: 0.15 for i in range(6)},
                                  {"Tue:lunch": 0.6, "Thu:lunch": 0.6, "Sat:lunch": 0.4,
                                   "Thu:evening": 0.3, "Sat:evening": 0.5}),
            "occasional": seg(150, -3.0, 1.0, 0.5, 0.3, 0.05, 0.0, 0.05, 20, 2.0,
                              {i: 0.1 for i in range(6)},
                              {"Tue:lunch": 0.5, "Thu:lunch": 0.5, "Sat:lunch": 0.6}),
            "loyal_local": seg(40, -2.2, 3.0, 0.5, 0.2, 0.12, 0.0, 0.2, 60, 2.0,
                               {0: 0.1, 2: 0.05, 4: 0.2, 5: 0.2},
                               {"Sat:evening": 0.6, "Thu:lunch": 0.4, "Tue:lunch": 0.4}),
        },
        "schedule": route_schedule,
    }


VENDORS = [office_spec(), brewery_spec(), route_spec()]


# ---------------------------------------------------------------- generation

def weather(spec, d):
    h = hashlib.sha256(f"{spec['seed']}|{spec['slug']}|{d.isoformat()}".encode()).digest()
    r = random.Random(int.from_bytes(h[:8], "big"))
    doy = d.timetuple().tm_yday
    mean = spec["temp_mean"] + spec["temp_amp"] * math.cos(2 * math.pi * (doy - 200) / 365.0)
    temp = round(mean + r.gauss(0, 2.5), 1)
    if r.random() < RAIN_PROB:
        precip = round(max(0.1, r.expovariate(1.0 / RAIN_MEAN_MM)), 1)
    else:
        precip = 0.0
    wind = round(r.uniform(0, 40), 1)
    if precip > 0:
        cond = "snow" if temp <= 0 else ("storm" if precip >= 15 else "rain")
    else:
        cond = "cloudy" if r.random() < 0.3 else "clear"
    return {"temp": temp, "precip": precip, "wind": wind, "cond": cond}


def plan(spec, slots, prng):
    stops = []
    seen = set()
    for d, li in slots:
        assert d not in seen, d
        seen.add(d)
        place = spec["locations"][li]
        w = weather(spec, d)
        flag = "none"
        if d in HOLIDAYS:
            flag = "holiday"
        elif place["type"] in ("brewery", "event") and prng.random() < 0.35:
            flag = "nearby_event"
        cancel = ""
        if w["precip"] >= 12 and prng.random() < 0.6:
            cancel = "weather"
        elif place["permit_status"] == "pending" and prng.random() < 0.25:
            cancel = "permit"
        elif prng.random() < 0.03:
            cancel = "equipment"
        stops.append({"date": d, "li": li, "weather": w, "flag": flag, "cancel": cancel})
    return stops


def to_min(hhmm):
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def to_hhmm(minutes):
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def resolve_segments(spec, lids):
    out = {}
    for name, s in spec["segments"].items():
        assert 0 <= s["p"] <= 3 and s["w"] >= 0 and 0 <= s["loyalty"] <= 1, name
        aff = {lids[i]: float(s["loc"].get(i, 0.0)) for i in range(len(lids))}
        assert sum(aff.values()) <= 1 + 1e-9, name
        out[name] = {
            "N": s["N"], "b0": s["b0"], "a": s["a"], "t": s["t"], "p": s["p"],
            "w": s["w"], "e": s["e"], "loyalty": s["loyalty"],
            "habit_half_life_days": s["hl"], "rain_threshold_mm": s["thr"],
            "location_affinity": aff,
            "schedule_affinity": full_schedule(s["sched"]),
        }
    return out


def simulate(spec, segs, lids, stops):
    rng = random.Random(spec["seed"])
    truck = spec["truck"]
    tid = uid(spec["slug"], "truck", truck["name"])
    habit = {}
    rows = []
    for st in stops:
        d = st["date"]
        place = spec["locations"][st["li"]]
        lid = lids[st["li"]]
        w = st["weather"]
        base = {
            "id": uid(spec["slug"], "stop", d.isoformat()),
            "truck_id": tid,
            "location_id": lid,
            "date": d.isoformat(),
            "start_time": place["typical_start"],
            "end_time": place["typical_end"],
            "temp_c": f"{w['temp']:.1f}",
            "precip_mm": f"{w['precip']:.1f}",
            "wind_kph": f"{w['wind']:.1f}",
            "condition": w["cond"],
            "event_flag": st["flag"],
        }
        if st["cancel"]:
            base.update(gross_sales_cents="", transactions_count="", sold_out_at="",
                        cancelled="true", cancel_reason=st["cancel"])
            rows.append(base)
            continue

        start_m = to_min(place["typical_start"])
        end_m = to_min(place["typical_end"])
        hours = (end_m - start_m) / 60.0
        daypart = "lunch" if place["typical_start"] < "15:00" else "evening"
        key = f"{DAYS[d.weekday()]}:{daypart}"
        flagged = 1 if st["flag"] != "none" else 0
        orders = 0
        for name, s in segs.items():
            hk = (name, lid)
            val, last = habit.get(hk, (0.0, None))
            if last is not None:
                val *= 0.5 ** ((d - last).days / s["habit_half_life_days"])
            u = (s["b0"]
                 + s["a"] * s["location_affinity"][lid]
                 + s["t"] * s["schedule_affinity"][key]
                 - s["p"] * PRICE_CHANGE
                 - s["w"] * max(0.0, w["precip"] - s["rain_threshold_mm"])
                 + s["e"] * flagged
                 + s["loyalty"] * val)
            prob = 1.0 / (1.0 + math.exp(-u))
            visitors = sum(1 for _ in range(s["N"]) if rng.random() < prob)
            orders += visitors
            habit[hk] = (val + (1 - val) * prob, d)

        cap = int(truck["capacity_per_hour"] * hours)
        sold_out = ""
        if orders > cap:
            orders = cap
            sold_out = to_hhmm(end_m - rng.randint(0, 59))
        sales = round(orders * place["aov_cents"] * rng.gauss(1, 0.05))
        base.update(gross_sales_cents=str(max(0, sales)), transactions_count=str(orders),
                    sold_out_at=sold_out, cancelled="false", cancel_reason="")
        rows.append(base)
    return rows


def build_vendor(spec):
    slug = spec["slug"]
    vid = uid(slug, "vendor", slug)
    truck = spec["truck"]
    tid = uid(slug, "truck", truck["name"])
    locs = []
    lids = []
    for place in spec["locations"]:
        lid = uid(slug, "location", place["name"])
        lids.append(lid)
        locs.append({
            "id": lid, "name": place["name"], "address": place["address"],
            "area_only": False, "lat": place["lat"], "lng": place["lng"],
            "type": place["type"], "permit_status": place["permit_status"],
            "typical_start": place["typical_start"], "typical_end": place["typical_end"],
        })
    vendor_doc = {
        "vendor": {"id": vid, "name": spec["name"], "timezone": spec["timezone"],
                   "currency": "USD"},
        "trucks": [{"id": tid, "name": truck["name"],
                    "capacity_per_hour": truck["capacity_per_hour"]}],
        "locations": locs,
    }

    segs = resolve_segments(spec, lids)
    plan_rng = random.Random(spec["seed"] + 1)
    sched_rng = random.Random(spec["seed"] + 2)
    slots = spec["schedule"](spec, sched_rng)
    stops = plan(spec, slots, plan_rng)
    rows = simulate(spec, segs, lids, stops)

    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=CSV_HEADER, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)

    truth = {
        "generator_version": GENERATOR_VERSION,
        "seed": spec["seed"],
        "price_change": PRICE_CHANGE,
        "segments": segs,
        "avg_order_value_cents": {lid: place["aov_cents"]
                                  for lid, place in zip(lids, spec["locations"])},
    }
    return vendor_doc, buf.getvalue(), truth


def dumps(doc):
    return json.dumps(doc, indent=2) + "\n"


def build_all():
    out = {}
    for spec in VENDORS:
        vendor_doc, csv_text, truth = build_vendor(spec)
        slug = spec["slug"]
        out[f"{slug}/vendor.json"] = dumps(vendor_doc)
        out[f"{slug}/stops.csv"] = csv_text
        out[f"{slug}/truth.json"] = dumps(truth)
    return out


def main(argv):
    files = build_all()
    if "--check" in argv:
        bad = []
        for rel, text in files.items():
            try:
                with open(os.path.join(HERE, rel), encoding="utf-8", newline="") as f:
                    current = f.read()
            except OSError:
                bad.append(rel)
                continue
            if current != text:
                bad.append(rel)
        for rel in bad:
            print(f"differs or missing: {rel}", file=sys.stderr)
        if bad:
            return 1
        print("fixtures up to date")
        return 0
    for rel, text in files.items():
        path = os.path.join(HERE, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        print(f"wrote {rel}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
