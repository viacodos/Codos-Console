from typing import Any

PLAN_USAGE_CONFIG: dict[str, dict[str, Any]] = {
    "starter": {
        "label": "Starter",
        "monthlyPrice": 99.0,
        "annualMonthlyPrice": 84.0,
        "limitMinutes": 350,
        "overageRate": 0.30,
    },
    "growth": {
        "label": "Growth",
        "monthlyPrice": 199.0,
        "annualMonthlyPrice": 169.0,
        "limitMinutes": 900,
        "overageRate": 0.25,
    },
    "enterprise": {
        "label": "Pro Enterprise",
        "monthlyPrice": 399.0,
        "annualMonthlyPrice": 339.0,
        "limitMinutes": 2000,
        "overageRate": 0.22,
    },
}

RECHARGE_PACK_CATALOG: dict[str, dict[str, Any]] = {
    "recharge_100": {"name": "100 Min Quick Recharge", "minutes": 100, "price": 25.0},
    "recharge_250": {"name": "250 Min Busy-Season Pack", "minutes": 250, "price": 59.0},
    "recharge_500": {"name": "500 Min Volume Top-Up", "minutes": 500, "price": 110.0},
    "pack_100": {"name": "Starter Top-Up", "minutes": 100, "price": 25.0},
    "pack_250": {"name": "Growth Top-Up", "minutes": 250, "price": 59.0},
    "pack_500": {"name": "Scale Top-Up", "minutes": 500, "price": 110.0},
}

WHOLESALE_VOICE_COST_PER_MIN = 0.12
