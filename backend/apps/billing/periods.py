import calendar
from datetime import timedelta

from .models import Interval


def add_months(dt, months):
    month_index = dt.month - 1 + months
    year = dt.year + month_index // 12
    month = month_index % 12 + 1
    day = min(dt.day, calendar.monthrange(year, month)[1])
    return dt.replace(year=year, month=month, day=day)


def next_period_end(start, interval):
    return add_months(start, 12 if interval == Interval.YEAR else 1)


def days(n):
    return timedelta(days=n)
