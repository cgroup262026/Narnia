from collections import Counter
from datetime import datetime, timedelta, timezone

from app import endpoint, require, rows
from looks import saved_looks


@endpoint
def handler(user, claims, method, path, body):
    require(method == "GET" and path == "/statistics", "Unknown route", 404)
    owned = {row["sk"][5:] for row in rows(user, "item#")}
    looks = list(saved_looks(user, owned))
    now = datetime.now(timezone.utc)
    year, month = divmod(now.year * 12 + now.month - 3, 12)
    current = now.strftime("%Y-%m-01")
    previous = (now.replace(day=1) - timedelta(days=1)).strftime("%Y-%m-01")
    starts = {"All Time": "", "This Month": current, "Last Month": previous,
              "Last 3 Months": f"{year:04d}-{month + 1:02d}-01"}
    periods = {}
    for period, start in starts.items():
        counts = Counter()
        total = 0
        for look in looks:
            for day in look["dates"]:
                if day >= start and (period != "Last Month" or day < current):
                    counts.update(look["ids"])
                    total += 1
        periods[period] = dict(wears=total, counts=counts)
    return dict(periods=periods, favorites=sum(look["favorite"] for look in looks))
