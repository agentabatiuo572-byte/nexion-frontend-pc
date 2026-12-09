/**
 * 首页 v3 开发预览的样本，照抄设计稿 daily-report/proto/fixtures.json（2026-12-08，probe-home 已核对）。
 * 只给 /dev-preview/home 用，不进首页：真实首页的数一律来自接口。
 * 另加两个单边资金样本（跟进 impl-home-look-1 第 1 条）：只有入金读权、只有提现读权。
 * edges：366 天跨年活动和待办局部失败。report-short-history：统计起点截短到四天。
 * 净入金入金和提现都为 0 的样本就是 zero。
 * 文件末尾另组两个样本：midnight-outflow（零点刚过、昨天还没汇总完且为负），devices-all-running（设备只有运行中一类）。
 */
export const HOME_FIXTURES = {
  "shell": {
    "now": "2026-12-07 周一 13:05（北京时间）",
    "topbarUtc": "05:05:00 UTC",
    "operator": "运营-林晓",
    "role": "超级管理员",
    "coverage": "186.4%",
    "bell": 8,
    "phase": "P1 阶段 · 第 1/12 月"
  },
  "states": {
    "data": {
      "loaded": "13:05 加载（北京时间）",
      "pending": {
        "limit": 5,
        "items": [
          {
            "title": "待审批操作 3 条",
            "sub": "最早一条：停用账号 · 请在审批详情核对",
            "owner": "其他",
            "href": "/platform/audit"
          },
          {
            "title": "待审核提现 2 笔",
            "owner": "财务",
            "href": "/finance/withdrawals?status=REVIEW_PENDING"
          },
          {
            "title": "客服待跟进 15 位",
            "owner": "客服",
            "href": "/service/overview?view=todo&entry=overview"
          },
          {
            "title": "设备出错重试中 6 台",
            "owner": "设备",
            "href": "/devices/ops?simState=ERROR",
            "sub": "系统每 30 秒自动重试，持续出错看设备详情"
          },
          {
            "title": "旧任务未结清 5 台",
            "sub": "结清前不接新单，先核对旧任务",
            "owner": "设备",
            "href": "/devices/ops?simState=LEGACY_PENDING"
          },
          {
            "title": "设备等待配置 3 台",
            "owner": "设备",
            "href": "/devices/ops?simState=WAITING_CONFIG",
            "sub": "没有可用任务，去任务池核对"
          }
        ],
        "fundSafety": "资金安全：正常，可覆盖 1 年以上",
        "render": "最多 5 个完整行；超出的写一行「其余 N 项：<各项完整标题>」",
        "emptyText": "一切正常，没有要你处理的事"
      },
      "yesterday": {
        "date": "12-06",
        "weekday": "周日",
        "net": "101385.131623",
        "status": "full",
        "trend": [
          {
            "date": "11-30",
            "weekday": "周一",
            "net": "109198.90294",
            "status": "full"
          },
          {
            "date": "12-01",
            "weekday": "周二",
            "net": "78291.9061",
            "status": "full"
          },
          {
            "date": "12-02",
            "weekday": "周三",
            "net": "-36468.65",
            "status": "full"
          },
          {
            "date": "12-03",
            "weekday": "周四",
            "net": "215802.39",
            "status": "full"
          },
          {
            "date": "12-04",
            "weekday": "周五",
            "net": "-21978.026",
            "status": "full"
          },
          {
            "date": "12-05",
            "weekday": "周六",
            "net": "73201.5361",
            "status": "full"
          },
          {
            "date": "12-06",
            "weekday": "周日",
            "net": "101385.131623",
            "status": "full"
          }
        ],
        "activity": {
          "name": "双十二预热·首充加赠",
          "from": "12-05",
          "to": "12-14",
          "day": 2,
          "days": 10
        },
        "timezone": "Asia/Shanghai",
        "statisticsStart": "2026-07-01",
        "from": "2026-11-30",
        "to": "2026-12-06",
        "asOf": "2026-12-07T00:00:00+08:00"
      },
      "business": {
        "today": {
          "meta": "12-07 00:00 起 · 截至 12-07 13:05 · 北京时间",
          "compWindow": "12-06 00:00 到 12-06 13:05",
          "dep": {
            "amt": "143816.899",
            "prev": "151204.36",
            "count": 834
          },
          "wd": {
            "amt": "77661.27",
            "prev": "98345.5",
            "count": 295
          },
          "net": {
            "amt": "66155.629",
            "prev": "52858.86"
          },
          "sale": {
            "amt": "38846.9",
            "prev": "41120.5",
            "orders": 135,
            "aov": "287.754815",
            "refunds": "1200"
          },
          "reg": {
            "count": 412,
            "prev": 388,
            "fd": 155,
            "fp": 62,
            "cum": 48213
          },
          "act": {
            "count": 2904,
            "prev": 2766,
            "available": true
          }
        },
        "week": {
          "meta": "12-07 00:00 起（本周从周一算）· 截至 12-07 13:05 · 北京时间",
          "compWindow": "11-30 00:00 到 11-30 13:05",
          "dep": {
            "amt": "143816.899",
            "prev": "138420.5",
            "count": 834
          },
          "wd": {
            "amt": "77661.27",
            "prev": "70115.3",
            "count": 295
          },
          "net": {
            "amt": "66155.629",
            "prev": "68305.2"
          },
          "sale": {
            "amt": "38846.9",
            "prev": "36980",
            "orders": 135,
            "aov": "287.754815",
            "refunds": "1200"
          },
          "reg": {
            "count": 412,
            "prev": 398,
            "fd": 155,
            "fp": 62,
            "cum": 48213
          },
          "act": {
            "count": 2904,
            "prev": 2810,
            "available": true
          },
          "_simulatedPrev": true
        },
        "month": {
          "meta": "12-01 00:00 起 · 截至 12-07 13:05 · 北京时间",
          "compWindow": "11-01 00:00 到 11-07 13:05",
          "dep": {
            "amt": "1607665.3769",
            "prev": "912050.8",
            "count": 9013
          },
          "wd": {
            "amt": "1131275.460077",
            "prev": "501420.3",
            "count": 4065
          },
          "net": {
            "amt": "476389.916823",
            "prev": "410630.5"
          },
          "sale": {
            "amt": "271530.4",
            "prev": "264100.0",
            "orders": 942,
            "aov": "288.248832",
            "refunds": "8400"
          },
          "reg": {
            "count": 2816,
            "prev": 2745,
            "fd": 1345,
            "fp": 438,
            "cum": 48213
          },
          "act": {
            "count": 11420,
            "prev": 11050,
            "available": true
          }
        },
        "all": {
          "meta": "2026-07-01 起 · 按天汇总到 12-06 · 北京时间",
          "compWindow": null,
          "dep": {
            "amt": "18426510.72",
            "prev": null,
            "count": 102480
          },
          "wd": {
            "amt": "10184220.45",
            "prev": null,
            "count": 38912
          },
          "net": {
            "amt": "8242290.27",
            "prev": null
          },
          "sale": {
            "amt": "6128490.5",
            "prev": null,
            "orders": 21310,
            "aov": "287.587541",
            "refunds": "142600"
          },
          "reg": {
            "count": 48213,
            "prev": null,
            "fd": 19402,
            "fp": 8620,
            "cum": 48213
          },
          "act": {
            "count": null,
            "prev": null,
            "available": false
          }
        }
      },
      "current": {
        "dev": {
          "running": 18420,
          "waiting": 1208,
          "stopped": 1394,
          "other": 14,
          "total": 21036
        },
        "withdrawProcessing": 4,
        "exchangeQueue": {
          "depth": 6,
          "hours": 4
        },
        "rewardPending": {
          "people": 37,
          "items": 3
        }
      }
    },
    "zero": {
      "loaded": "19:38 加载（北京时间）",
      "pending": {
        "limit": 5,
        "items": [
          {
            "title": "待审批操作 1 条",
            "sub": "编辑商品 · UVELBox S100 · 日产 UVT 2.5（原 10）",
            "owner": "其他",
            "href": "/platform/audit"
          },
          {
            "title": "客服待跟进 4 位",
            "owner": "客服",
            "href": "/service/overview?view=todo&entry=overview"
          }
        ],
        "fundSafety": "资金安全：正常，可覆盖 1 年以上",
        "render": "最多 5 个完整行；超出的写一行「其余 N 项：<各项完整标题>」",
        "emptyText": "一切正常，没有要你处理的事"
      },
      "yesterday": {
        "date": "12-06",
        "weekday": "周日",
        "net": "0",
        "status": "full",
        "trend": [
          {
            "date": "11-30",
            "weekday": "周一",
            "net": "0",
            "status": "full"
          },
          {
            "date": "12-01",
            "weekday": "周二",
            "net": "1500",
            "status": "full"
          },
          {
            "date": "12-02",
            "weekday": "周三",
            "net": "0",
            "status": "full"
          },
          {
            "date": "12-03",
            "weekday": "周四",
            "net": "-600",
            "status": "full"
          },
          {
            "date": "12-04",
            "weekday": "周五",
            "net": "2700",
            "status": "full"
          },
          {
            "date": "12-05",
            "weekday": "周六",
            "net": "-500",
            "status": "full"
          },
          {
            "date": "12-06",
            "weekday": "周日",
            "net": "0",
            "status": "full"
          }
        ],
        "activity": null,
        "timezone": "Asia/Shanghai",
        "statisticsStart": "2026-07-01",
        "from": "2026-11-30",
        "to": "2026-12-06",
        "asOf": "2026-12-07T00:00:00+08:00"
      },
      "business": {
        "today": {
          "meta": "12-07 00:00 起 · 截至 12-07 19:38 · 北京时间",
          "compWindow": "12-06 00:00 到 12-06 19:38",
          "dep": {
            "amt": "0",
            "prev": "0",
            "count": 0
          },
          "wd": {
            "amt": "0",
            "prev": "0",
            "count": 0
          },
          "net": {
            "amt": "0",
            "prev": "0"
          },
          "sale": {
            "amt": "0",
            "prev": "0",
            "orders": 0,
            "aov": null,
            "refunds": "0"
          },
          "reg": {
            "count": 0,
            "prev": 0,
            "fd": 0,
            "fp": 0,
            "cum": 114
          },
          "act": {
            "count": 13,
            "prev": 14,
            "available": true
          }
        },
        "week": {
          "meta": "12-07 00:00 起（本周从周一算）· 截至 12-07 19:38 · 北京时间",
          "compWindow": "11-30 00:00 到 11-30 19:38",
          "dep": {
            "amt": "0",
            "prev": "0",
            "count": 0
          },
          "wd": {
            "amt": "0",
            "prev": "0",
            "count": 0
          },
          "net": {
            "amt": "0",
            "prev": "0"
          },
          "sale": {
            "amt": "0",
            "prev": "0",
            "orders": 0,
            "aov": null,
            "refunds": "0"
          },
          "reg": {
            "count": 0,
            "prev": 0,
            "fd": 0,
            "fp": 0,
            "cum": 114
          },
          "act": {
            "count": 13,
            "prev": 12,
            "available": true
          },
          "_simulatedPrev": true
        },
        "month": {
          "meta": "12-01 00:00 起 · 截至 12-07 19:38 · 北京时间",
          "compWindow": "11-01 00:00 到 11-07 19:38",
          "dep": {
            "amt": "4200",
            "prev": "3800",
            "count": 5
          },
          "wd": {
            "amt": "1100",
            "prev": "900",
            "count": 2
          },
          "net": {
            "amt": "3100",
            "prev": "2900"
          },
          "sale": {
            "amt": "2400",
            "prev": "2100",
            "orders": 4,
            "aov": "600",
            "refunds": "0"
          },
          "reg": {
            "count": 8,
            "prev": 6,
            "fd": 3,
            "fp": 2,
            "cum": 114
          },
          "act": {
            "count": 29,
            "prev": 26,
            "available": true
          }
        },
        "all": {
          "meta": "2026-10-15 起 · 按天汇总到 12-06 · 北京时间",
          "compWindow": null,
          "dep": {
            "amt": "28640",
            "prev": null,
            "count": 31
          },
          "wd": {
            "amt": "8920",
            "prev": null,
            "count": 12
          },
          "net": {
            "amt": "19720",
            "prev": null
          },
          "sale": {
            "amt": "16400",
            "prev": null,
            "orders": 22,
            "aov": "745.454545",
            "refunds": "400"
          },
          "reg": {
            "count": 114,
            "prev": null,
            "fd": 28,
            "fp": 19,
            "cum": 114
          },
          "act": {
            "count": null,
            "prev": null,
            "available": false
          }
        }
      },
      "current": {
        "dev": {
          "running": 52,
          "waiting": 0,
          "stopped": 6,
          "other": 0,
          "total": 58
        },
        "withdrawProcessing": 0,
        "exchangeQueue": {
          "depth": 0,
          "hours": null
        },
        "rewardPending": {
          "people": 7,
          "items": 0
        }
      },
      "shell": {
        "now": "2026-12-07 周一 19:38（北京时间）",
        "topbarUtc": "11:38:00 UTC"
      }
    },
    "outflow": {
      "loaded": "13:05 加载（北京时间）",
      "pending": {
        "limit": 5,
        "items": [
          {
            "title": "待审批操作 3 条",
            "sub": "最早一条：停用账号 · 请在审批详情核对",
            "owner": "其他",
            "href": "/platform/audit"
          },
          {
            "title": "待审核提现 2 笔",
            "owner": "财务",
            "href": "/finance/withdrawals?status=REVIEW_PENDING"
          },
          {
            "title": "客服待跟进 15 位",
            "owner": "客服",
            "href": "/service/overview?view=todo&entry=overview"
          },
          {
            "title": "设备出错重试中 6 台",
            "owner": "设备",
            "href": "/devices/ops?simState=ERROR",
            "sub": "系统每 30 秒自动重试，持续出错看设备详情"
          },
          {
            "title": "旧任务未结清 5 台",
            "sub": "结清前不接新单，先核对旧任务",
            "owner": "设备",
            "href": "/devices/ops?simState=LEGACY_PENDING"
          },
          {
            "title": "设备等待配置 3 台",
            "owner": "设备",
            "href": "/devices/ops?simState=WAITING_CONFIG",
            "sub": "没有可用任务，去任务池核对"
          }
        ],
        "fundSafety": "资金安全：正常，可覆盖 1 年以上",
        "render": "最多 5 个完整行；超出的写一行「其余 N 项：<各项完整标题>」",
        "emptyText": "一切正常，没有要你处理的事"
      },
      "yesterday": {
        "date": "12-06",
        "weekday": "周日",
        "net": "-18221.0989",
        "status": "full",
        "trend": [
          {
            "date": "11-30",
            "weekday": "周一",
            "net": "6512.4",
            "status": "full"
          },
          {
            "date": "12-01",
            "weekday": "周二",
            "net": "12480.2",
            "status": "full"
          },
          {
            "date": "12-02",
            "weekday": "周三",
            "net": "-9860.45",
            "status": "full"
          },
          {
            "date": "12-03",
            "weekday": "周四",
            "net": "4210.7",
            "status": "full"
          },
          {
            "date": "12-04",
            "weekday": "周五",
            "net": "-15322.9",
            "status": "full"
          },
          {
            "date": "12-05",
            "weekday": "周六",
            "net": "3987.35",
            "status": "full"
          },
          {
            "date": "12-06",
            "weekday": "周日",
            "net": "-18221.0989",
            "status": "full"
          }
        ],
        "activity": {
          "name": "双十二预热·首充加赠",
          "from": "12-05",
          "to": "12-14",
          "day": 2,
          "days": 10
        },
        "timezone": "Asia/Shanghai",
        "statisticsStart": "2026-07-01",
        "from": "2026-11-30",
        "to": "2026-12-06",
        "asOf": "2026-12-07T00:00:00+08:00"
      },
      "business": {
        "today": {
          "meta": "12-07 00:00 起 · 截至 12-07 13:05 · 北京时间",
          "compWindow": "12-06 00:00 到 12-06 13:05",
          "dep": {
            "amt": "60611.5789",
            "prev": "64902.05",
            "count": 512
          },
          "wd": {
            "amt": "73215.91",
            "prev": "56546.85",
            "count": 288
          },
          "net": {
            "amt": "-12604.3311",
            "prev": "8355.2"
          },
          "sale": {
            "amt": "38846.9",
            "prev": "41120.5",
            "orders": 135,
            "aov": "287.754815",
            "refunds": "1200"
          },
          "reg": {
            "count": 412,
            "prev": 388,
            "fd": 155,
            "fp": 62,
            "cum": 48213
          },
          "act": {
            "count": 2904,
            "prev": 2766,
            "available": true
          }
        },
        "week": {
          "meta": "12-07 00:00 起（本周从周一算）· 截至 12-07 13:05 · 北京时间",
          "compWindow": "11-30 00:00 到 11-30 13:05",
          "dep": {
            "amt": "60611.5789",
            "prev": "31480.6",
            "count": 512
          },
          "wd": {
            "amt": "73215.91",
            "prev": "28360",
            "count": 288
          },
          "net": {
            "amt": "-12604.3311",
            "prev": "3120.6"
          },
          "sale": {
            "amt": "38846.9",
            "prev": "36980",
            "orders": 135,
            "aov": "287.754815",
            "refunds": "1200"
          },
          "reg": {
            "count": 412,
            "prev": 398,
            "fd": 155,
            "fp": 62,
            "cum": 48213
          },
          "act": {
            "count": 2904,
            "prev": 2810,
            "available": true
          },
          "_simulatedPrev": true
        },
        "month": {
          "meta": "12-01 00:00 起 · 截至 12-07 13:05 · 北京时间",
          "compWindow": "11-01 00:00 到 11-07 13:05",
          "dep": {
            "amt": "684120.32",
            "prev": "790210.4",
            "count": 3812
          },
          "wd": {
            "amt": "719450.85",
            "prev": "650110.2",
            "count": 2210
          },
          "net": {
            "amt": "-35330.53",
            "prev": "140100.2"
          },
          "sale": {
            "amt": "271530.4",
            "prev": "264100.0",
            "orders": 942,
            "aov": "288.248832",
            "refunds": "8400"
          },
          "reg": {
            "count": 2816,
            "prev": 2745,
            "fd": 1094,
            "fp": 438,
            "cum": 48213
          },
          "act": {
            "count": 11420,
            "prev": 11050,
            "available": true
          }
        },
        "all": {
          "meta": "2026-07-01 起 · 按天汇总到 12-06 · 北京时间",
          "compWindow": null,
          "dep": {
            "amt": "18343305.4",
            "prev": null,
            "count": 102158
          },
          "wd": {
            "amt": "10179775.09",
            "prev": null,
            "count": 38905
          },
          "net": {
            "amt": "8163530.31",
            "prev": null
          },
          "sale": {
            "amt": "6128490.5",
            "prev": null,
            "orders": 21310,
            "aov": "287.587541",
            "refunds": "142600"
          },
          "reg": {
            "count": 48213,
            "prev": null,
            "fd": 19402,
            "fp": 8620,
            "cum": 48213
          },
          "act": {
            "count": null,
            "prev": null,
            "available": false
          }
        }
      },
      "current": {
        "dev": {
          "running": 18420,
          "waiting": 1208,
          "stopped": 1394,
          "other": 14,
          "total": 21036
        },
        "withdrawProcessing": 9,
        "exchangeQueue": {
          "depth": 6,
          "hours": 4
        },
        "rewardPending": {
          "people": 37,
          "items": 3
        }
      }
    }
  },
  "variants": {
    "midnight": {
      "base": "data",
      "shell": {
        "now": "2026-12-07 周一 00:03（北京时间）",
        "topbarUtc": "16:03:00 UTC"
      },
      "state": {
        "loaded": "00:03 加载（北京时间）",
        "yesterday": {
          "today": "2026-12-07",
          "date": "2026-12-06",
          "weekday": "周日",
          "timezone": "Asia/Shanghai",
          "statisticsStart": "2026-07-01",
          "from": "2026-11-30",
          "to": "2026-12-06",
          "asOf": "2026-12-06T23:58:00+08:00",
          "net": "101073.131623",
          "status": "partial",
          "trend": [
            {
              "date": "2026-11-30",
              "weekday": "周一",
              "net": "109198.90294",
              "status": "full"
            },
            {
              "date": "2026-12-01",
              "weekday": "周二",
              "net": "78291.9061",
              "status": "full"
            },
            {
              "date": "2026-12-02",
              "weekday": "周三",
              "net": "-36468.65",
              "status": "full"
            },
            {
              "date": "2026-12-03",
              "weekday": "周四",
              "net": "215802.39",
              "status": "full"
            },
            {
              "date": "2026-12-04",
              "weekday": "周五",
              "net": "-21978.026",
              "status": "full"
            },
            {
              "date": "2026-12-05",
              "weekday": "周六",
              "net": "73201.5361",
              "status": "full"
            },
            {
              "date": "2026-12-06",
              "weekday": "周日",
              "net": "101073.131623",
              "status": "partial"
            }
          ],
          "activity": {
            "name": "双十二预热·首充加赠",
            "from": "2026-12-05",
            "to": "2026-12-14",
            "day": 2,
            "days": 10
          }
        },
        "business": {
          "today": {
            "timezone": "Asia/Shanghai",
            "asOf": "2026-12-07T00:03:00+08:00",
            "range": {
              "from": "2026-12-07T00:00:00+08:00",
              "toExclusive": "2026-12-07T00:03:00+08:00"
            },
            "comparison": {
              "from": "2026-12-06T00:00:00+08:00",
              "toExclusive": "2026-12-06T00:03:00+08:00"
            },
            "meta": "12-07 00:00 起 · 截至 12-07 00:03 · 北京时间",
            "compWindow": "12-06 00:00 到 12-06 00:03",
            "dep": {
              "amt": "0",
              "prev": "0",
              "count": 0
            },
            "wd": {
              "amt": "0",
              "prev": "0",
              "count": 0
            },
            "net": {
              "amt": "0",
              "prev": "0"
            },
            "sale": {
              "amt": "0",
              "prev": "0",
              "orders": 0,
              "aov": null,
              "refunds": "0"
            },
            "reg": {
              "count": 0,
              "prev": 0,
              "fd": 0,
              "fp": 0,
              "cum": 47801
            },
            "act": {
              "count": 2,
              "prev": 1,
              "available": true
            }
          },
          "week": {
            "timezone": "Asia/Shanghai",
            "asOf": "2026-12-07T00:03:00+08:00",
            "range": {
              "from": "2026-12-07T00:00:00+08:00",
              "toExclusive": "2026-12-07T00:03:00+08:00"
            },
            "comparison": {
              "from": "2026-11-30T00:00:00+08:00",
              "toExclusive": "2026-11-30T00:03:00+08:00"
            },
            "meta": "12-07 00:00 起 · 截至 12-07 00:03 · 北京时间",
            "compWindow": "11-30 00:00 到 11-30 00:03",
            "dep": {
              "amt": "0",
              "prev": "0",
              "count": 0
            },
            "wd": {
              "amt": "0",
              "prev": "0",
              "count": 0
            },
            "net": {
              "amt": "0",
              "prev": "0"
            },
            "sale": {
              "amt": "0",
              "prev": "0",
              "orders": 0,
              "aov": null,
              "refunds": "0"
            },
            "reg": {
              "count": 0,
              "prev": 0,
              "fd": 0,
              "fp": 0,
              "cum": 47801
            },
            "act": {
              "count": 2,
              "prev": 1,
              "available": true
            }
          },
          "month": {
            "timezone": "Asia/Shanghai",
            "asOf": "2026-12-07T00:03:00+08:00",
            "range": {
              "from": "2026-12-01T00:00:00+08:00",
              "toExclusive": "2026-12-07T00:03:00+08:00"
            },
            "comparison": {
              "from": "2026-11-01T00:00:00+08:00",
              "toExclusive": "2026-11-07T00:03:00+08:00"
            },
            "meta": "12-01 00:00 起 · 截至 12-07 00:03 · 北京时间",
            "compWindow": "11-01 00:00 到 11-07 00:03",
            "dep": {
              "amt": "1463848.4779",
              "prev": "866000",
              "count": 8179
            },
            "wd": {
              "amt": "1053614.190077",
              "prev": "481000",
              "count": 3770
            },
            "net": {
              "amt": "410234.287823",
              "prev": "385000"
            },
            "sale": {
              "amt": "232683.5",
              "prev": "242000",
              "orders": 807,
              "aov": "288.331475",
              "refunds": "7200"
            },
            "reg": {
              "count": 2404,
              "prev": 2500,
              "fd": 1190,
              "fp": 376,
              "cum": 47801
            },
            "act": {
              "count": 10800,
              "prev": 10000,
              "available": true
            }
          },
          "all": {
            "timezone": "Asia/Shanghai",
            "statisticsStart": "2026-07-01",
            "asOf": "2026-12-06T23:58:00+08:00",
            "range": {
              "from": "2026-07-01T00:00:00+08:00",
              "toExclusive": "2026-12-06T23:58:00+08:00"
            },
            "comparison": null,
            "meta": "2026-07-01 起 · 按天汇总到 12-06 23:58 · 北京时间",
            "compWindow": null,
            "dep": {
              "amt": "18282381.821",
              "prev": null,
              "count": 101644
            },
            "wd": {
              "amt": "10106559.18",
              "prev": null,
              "count": 38617
            },
            "net": {
              "amt": "8175822.641",
              "prev": null
            },
            "sale": {
              "amt": "6089643.6",
              "prev": null,
              "orders": 21175,
              "aov": "287.586475",
              "refunds": "141400"
            },
            "reg": {
              "count": 47801,
              "prev": null,
              "fd": 19246,
              "fp": 8558,
              "cum": 47801
            },
            "act": {
              "count": null,
              "prev": null,
              "available": false,
              "reason": "ALL_TIME_ACTIVE_NOT_PROVIDED"
            }
          }
        }
      }
    },
    "edges": {
      "base": "data",
      "state": {
        "pending": {
          "limit": 5,
          "items": [
            {
              "title": "待审批操作 3 条",
              "sub": "最早一条：停用账号 · 请在审批详情核对",
              "owner": "其他",
              "href": "/platform/audit"
            },
            {
              "title": "待审核提现 2 笔",
              "owner": "财务",
              "href": "/finance/withdrawals?status=REVIEW_PENDING"
            },
            {
              "title": "客服待跟进 15 位",
              "owner": "客服",
              "href": "/service/overview?view=todo&entry=overview"
            },
            {
              "title": "设备出错重试中 6 台",
              "owner": "设备",
              "href": "/devices/ops?simState=ERROR",
              "sub": "系统每 30 秒自动重试，持续出错看设备详情"
            },
            {
              "title": "旧任务未结清 5 台",
              "sub": "结清前不接新单，先核对旧任务",
              "owner": "设备",
              "href": "/devices/ops?simState=LEGACY_PENDING"
            },
            {
              "title": "设备等待配置 3 台",
              "owner": "设备",
              "href": "/devices/ops?simState=WAITING_CONFIG",
              "sub": "没有可用任务，去任务池核对"
            },
            {
              "failed": true,
              "name": "越南盾充值待人工复核",
              "href": "/finance/recon?tab=bank&bankSettlementStatus=MANUAL_REVIEW",
              "reason": "网络超时，没有拿到结果。请稍后重试。"
            }
          ],
          "fundSafety": "资金安全：正常，可覆盖 1 年以上",
          "emptyText": "一切正常，没有要你处理的事"
        },
        "yesterday": {
          "date": "12-06",
          "weekday": "周日",
          "net": "101385.131623",
          "status": "full",
          "trend": [
            { "date": "11-30", "weekday": "周一", "net": "109198.90294", "status": "full" },
            { "date": "12-01", "weekday": "周二", "net": "78291.9061", "status": "full" },
            { "date": "12-02", "weekday": "周三", "net": "-36468.65", "status": "full" },
            {
              "date": "12-03",
              "weekday": "周四",
              "net": "215802.39",
              "status": "full"
            },
            {
              "date": "12-04",
              "weekday": "周五",
              "net": "-21978.026",
              "status": "full"
            },
            {
              "date": "12-05",
              "weekday": "周六",
              "net": "73201.5361",
              "status": "full"
            },
            {
              "date": "12-06",
              "weekday": "周日",
              "net": "101385.131623",
              "status": "full"
            }
          ],
          "activity": {
            "name": "年度会员成长计划",
            "from": "2026-07-01",
            "to": "2027-07-01",
            "day": 159,
            "days": 366
          },
          "timezone": "Asia/Shanghai",
          "statisticsStart": "2026-07-01",
          "from": "2026-11-30",
          "to": "2026-12-06",
          "asOf": "2026-12-07T00:00:00+08:00"
        }
      }
    },
    "report-short-history": {
      "base": "data",
      "authorities": ["finance_d1_read", "finance_d2_read"],
      "state": {
        "yesterday": {
          "date": "12-06",
          "weekday": "周日",
          "net": "101385.131623",
          "status": "full",
          "trend": [
            {
              "date": "12-03",
              "weekday": "周四",
              "net": "215802.39",
              "status": "full"
            },
            {
              "date": "12-04",
              "weekday": "周五",
              "net": "-21978.026",
              "status": "full"
            },
            {
              "date": "12-05",
              "weekday": "周六",
              "net": "73201.5361",
              "status": "full"
            },
            {
              "date": "12-06",
              "weekday": "周日",
              "net": "101385.131623",
              "status": "full"
            }
          ],
          "activity": null,
          "timezone": "Asia/Shanghai",
          "statisticsStart": "2026-12-03",
          "from": "2026-12-03",
          "to": "2026-12-06",
          "asOf": "2026-12-07T00:00:00+08:00"
        },
        "business": {
          "today": {
            "meta": "12-07 00:00 起 · 截至 12-07 13:05 · 北京时间",
            "compWindow": "12-06 00:00 到 12-06 13:05",
            "dep": { "amt": "143816.899", "prev": "151204.36", "count": 834 },
            "wd": { "amt": "77661.27", "prev": "98345.5", "count": 295 },
            "net": { "amt": "66155.629", "prev": "52858.86" }
          },
          "week": {
            "meta": "12-07 00:00 起 · 截至 12-07 13:05 · 北京时间",
            "compWindow": "11-30 00:00 到 11-30 13:05",
            "dep": { "amt": "143816.899", "prev": "0", "count": 834 },
            "wd": { "amt": "77661.27", "prev": "0", "count": 295 },
            "net": { "amt": "66155.629", "prev": "0" }
          },
          "month": {
            "meta": "12-01 00:00 起 · 截至 12-07 13:05 · 北京时间",
            "compWindow": "11-01 00:00 到 11-07 13:05",
            "dep": { "amt": "843816.899", "prev": "0", "count": 4034 },
            "wd": { "amt": "409250.238277", "prev": "0", "count": 1795 },
            "net": { "amt": "434566.660723", "prev": "0" }
          },
          "all": {
            "meta": "2026-12-03 起 · 按天汇总到 12-07 00:00 · 北京时间",
            "compWindow": null,
            "dep": { "amt": "700000", "prev": null, "count": 3200 },
            "wd": { "amt": "331588.968277", "prev": null, "count": 1500 },
            "net": { "amt": "368411.031723", "prev": null }
          }
        }
      }
    },
    "deposit-only": {
      "base": "data",
      "authorities": ["finance_d1_read"],
      "b6Menu": false
    },
    "withdraw-only": {
      "base": "data",
      "authorities": ["finance_d2_read"],
      "b6Menu": false
    },
    "reserve-error-redline": {
      "base": "data",
      "reserveError": "服务暂时不可用，请稍后重试。"
    },
    "stock-separate-read-times": {
      "base": "data",
      "separateStockReads": true
    },
    "pending-all-failed": {
      "base": "data",
      "authorities": ["device_e5_read"],
      "b6Menu": false,
      "deviceError": "服务暂时不可用，请稍后重试。"
    },
    "activity-rewards-error": {
      "base": "data",
      "promotionError": "服务暂时不可用，请稍后重试。"
    },
    "report-unpublished": {
      "base": "data",
      "state": {
        "yesterday": null,
        "yesterdayIssue": { "kind": "not-ready" }
      }
    },
    "noreport": {
      "base": "data",
      "b6Menu": false,
      "state": {
        "yesterday": null
      }
    }
  }
};

// 零点刚过、昨天还没汇总完且为负：时段读数和读取时刻沿用 midnight，只把昨天换成负数（末柱斜纹跟负向红色）。
const midnightState = HOME_FIXTURES.variants.midnight.state;
const midnightTrend = midnightState.yesterday.trend;
// 设备只有运行中一类：其余沿用 zero（没有待办，不和设备待办矛盾）。
Object.assign(HOME_FIXTURES.variants, {
  // 测试服实况：待办只有两条、近 7 天全是 0、没有活动（看行数少和走势只写一句时的版式）。
  "sparse": {
    base: "zero",
    state: {
      pending: {
        ...HOME_FIXTURES.states.zero.pending,
        items: [
          { title: "待审批操作 1 条", sub: "编辑商品 · UVELBox S100 · 日产 UVT 2.5（原 10）", owner: "其他", href: "/platform/audit" },
          { title: "客服待跟进 4 位", owner: "客服", href: "/service/overview?view=todo&entry=overview" },
        ],
      },
      yesterday: {
        ...HOME_FIXTURES.states.zero.yesterday,
        net: "0",
        trend: HOME_FIXTURES.states.zero.yesterday.trend.map((point) => ({ ...point, net: "0" })),
        activity: null,
      },
    },
  },
  "midnight-outflow": {
    base: "data",
    state: {
      ...midnightState,
      yesterday: { ...midnightState.yesterday, net: "-24380.52", trend: [...midnightTrend.slice(0, -1), { ...midnightTrend[midnightTrend.length - 1], net: "-24380.52" }] },
    },
  },
  "devices-all-running": {
    base: "zero",
    state: { current: { ...HOME_FIXTURES.states.zero.current, dev: { running: 58, waiting: 0, stopped: 0, other: 0, total: 58 } } },
  },
});
