"""The vendor history the engine works from. Built from the product API's JSON."""
from dataclasses import dataclass
from datetime import date

import numpy as np

from .errors import InvalidRequest

NO_EVENT = "none"


@dataclass(frozen=True)
class Location:
    id: str
    type: str
    name: str = ""
    drive_minutes: float = 0.0


@dataclass(frozen=True)
class Truck:
    id: str
    capacity_per_hour: float | None = None


@dataclass(frozen=True, eq=False)
class Stop:
    id: str
    truck_id: str
    location_id: str
    date: date
    start_time: str | None = None
    end_time: str | None = None
    transactions_count: int | None = None
    gross_sales_cents: int | None = None
    precip_mm: float | None = None
    event_flag: str = NO_EVENT
    sold_out_at: str | None = None
    cancelled: bool = False
    cancel_reason: str | None = None

    @property
    def ran(self) -> bool:
        """Service happened and something was recorded about it."""
        return not self.cancelled and (self.transactions_count is not None or self.gross_sales_cents is not None)


def hours_between(start: str | None, end: str | None) -> float | None:
    if start is None or end is None:
        return None
    minutes = (int(end[:2]) * 60 + int(end[3:])) - (int(start[:2]) * 60 + int(start[3:]))
    return (minutes % (24 * 60)) / 60.0


class History:
    def __init__(self, locations: list[Location], trucks: list[Truck], stops: list[Stop]):
        self.locations = {l.id: l for l in locations}
        self.location_ids = [l.id for l in locations]
        self.trucks = {t.id: t for t in trucks}
        self.stops = sorted(stops, key=lambda s: (s.date, s.start_time or "", s.location_id, s.truck_id))
        self.run_stops = [s for s in self.stops if s.ran]
        for s in self.stops:
            if s.location_id not in self.locations:
                raise InvalidRequest(f"A stop on {s.date} uses an unknown location.")

    @classmethod
    def from_dict(cls, data: dict) -> "History":
        try:
            locations = [Location(l["id"], l["type"], l.get("name", ""), float(l.get("drive_minutes") or 0))
                         for l in data["locations"]]
            trucks = [Truck(t["id"], t.get("capacity_per_hour")) for t in data["trucks"]]
            stops = []
            for s in data["stops"]:
                count, sales = s.get("transactions_count"), s.get("gross_sales_cents")
                if (count is not None and count < 0) or (sales is not None and sales < 0):
                    raise InvalidRequest("Sales and order counts cannot be negative.")
                stops.append(Stop(
                    id=s["id"], truck_id=s["truck_id"], location_id=s["location_id"],
                    date=date.fromisoformat(s["date"]), start_time=s.get("start_time"), end_time=s.get("end_time"),
                    transactions_count=count, gross_sales_cents=sales, precip_mm=s.get("precip_mm"),
                    event_flag=s.get("event_flag") or NO_EVENT, sold_out_at=s.get("sold_out_at"),
                    cancelled=bool(s.get("cancelled")), cancel_reason=s.get("cancel_reason")))
        except InvalidRequest:
            raise
        except (KeyError, TypeError, ValueError, AttributeError) as error:
            raise InvalidRequest(f"The history is missing or has a badly formed field: {error}") from error
        return cls(locations, trucks, stops)

    def up_to(self, when: date) -> "History":
        """What had happened by then. Planned stops, and past rows with nothing logged, are dropped."""
        return History(list(self.locations.values()), list(self.trucks.values()),
                       [s for s in self.stops if s.date <= when and (s.ran or s.cancelled)])

    @property
    def has_counts(self) -> bool:
        return any(s.transactions_count is not None for s in self.run_stops)

    @property
    def has_sales(self) -> bool:
        return any(s.gross_sales_cents is not None for s in self.run_stops)

    def capacity(self, stop) -> float:
        """Most orders this stop could serve. Infinite when the truck has no stated capacity."""
        truck = self.trucks.get(stop.truck_id)
        hours = hours_between(stop.start_time, stop.end_time)
        if truck is None or truck.capacity_per_hour is None or not hours:
            return np.inf
        return float(int(truck.capacity_per_hour * hours))

    def probe_stop(self, location_id: str, when: date, start_time: str, precip_mm: float = 0.0,
                   event_flag: str = NO_EVENT) -> Stop:
        """A made-up stop, for asking what the model expects there."""
        truck = next(iter(self.trucks))
        return Stop("probe", truck, location_id, when, start_time, None, precip_mm=precip_mm, event_flag=event_flag)
