# 研究与费率依据

核对时间为 2026-12-20，范围为美国站。区分官方表值、本地估算方法和账户才能确认的费用。首版未获得卖家授权，也无需授权运行。

## 工具与技术参考

| 实际查阅 | 对实现的影响 |
|---|---|
| [卖家精灵计算器](https://www.sellersprite.com/v3/calculator/index) · [利润说明](https://www.sellersprite.com/v3/knowledge/feature/how-to-use-fba-calculator) · [FBA 运费说明](https://www.sellersprite.com/cn/v3/knowledge/feature/how-to-calculate-fba-fee) | 核对包装、实重与泡重、按公斤头程、广告、佣金、配送、仓储、退货率、可再售数量与处理费等输入。参考其按单件拆费的思路。已在美国站网页表单核对首批 3 个子 ASIN，另对照 18 个跨类目商品的佣金，其中 5 个测试了头程和入库费统一后的平台费用、利润与采购上限，详见 VALIDATION.md。内部取整顺序和 ROI 分母未完整验证，未沿用示例报价、私有接口、阈值或界面。 |
| [AMZScout](https://amzscout.net/fba-fee-calculator/) · [Amazon 估费说明](https://sell.amazon.com/pricing/estimate) · [官方访客计算器](https://sellercentral.amazon.com/revcalpublic) | 对照单件净利、净利率和 ROI，并核对访客模式的单件仓储和入库选项。这里主动定义总成本 ROI、贡献利润、采购价联动损失。计算器只提供跳转和人工核对。 |
| [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) · [Side Panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) | 用户点击才授权，跨源会失效。在商品页点击后用 executeScript 注入打包的浮窗，关闭时卸载组件。Shadow DOM 隔离样式，同标签同源导航以 storage.session 标记恢复。汇率由后台请求，不传商品信息。非商品页可用侧栏，Chrome 116 起支持。 |
| [Product Fees](https://developer-docs.amazon/sp-api/docs/product-fees-api) · [getCatalogItem](https://developer-docs.amazon/sp-api/reference/getcatalogitem) | 后续经授权查询目录及包装信息、按 ASIN 和报价请求费用估算。接入需另做凭据管理、站点映射、授权刷新和限速。不把客户端秘密、刷新令牌放入扩展，未探测内部接口。 |
| [Frankfurter](https://frankfurter.dev/) · [USD/CNY 端点](https://api.frankfurter.dev/v2/rate/USD/CNY) | 公开日参考汇率。实请求确认 base、quote、rate、date 响应。网络或币种校验失败不覆盖旧值。仅用于估算，结算可手填。 |

## 代码与授权

逐个浅克隆查阅以下版本，未运行仓库脚本，未复制这些项目的源代码、素材或费率。未发现明确授权时按无复用许可处理。发行包仅随附实际打包的 React、React DOM、Scheduler、Zod 许可，见 THIRD_PARTY_NOTICES.txt。

| 仓库和提交 | 许可核对 | 查阅的实现与取舍 |
|---|---|---|
| [itsukiken1/sourcecalc](https://github.com/itsukiken1/sourcecalc/tree/b2617e4) | README 声明 MIT，无独立许可文件 | manifest.json、content.js、background.js。1688 多选择器、MutationObserver、消息取汇率和本地缓存。代码调用 alarms 但清单未列该权限。固定佣金与固定配送金额不适用于美国当前规则。 |
| [lucasmcnamara-173/seller-margin-overlay](https://github.com/lucasmcnamara-173/seller-margin-overlay/tree/d1b6c8b) | 未见仓库级许可 | manifest、后台 service_worker、adapters、overlay、fees、calc、storage、adapters.test.js 与 calc.test.js。比较划线价与 JSON-LD 回退、历史写入、静态注入、支付依赖和默认费率断言。这里避免全站注入、历史记录和计费服务。 |
| [G-jplume/profit-calculator](https://github.com/G-jplume/profit-calculator/tree/920b159) | README 声明 MIT，无独立许可文件 | calculator.py 的单位换算、围长、整箱运费、简化 FBA 和损益。独立拆出货代模式和官方计费。 |
| [hamptus/fbacalculator](https://github.com/hamptus/fbacalculator/tree/d7ea9fd) | LICENSE 为 MIT，2015 Aaron Hampton | fbacalculator.py、tests.py。归一化、尺寸段、立方英尺、体积重和费项测试，旧价不采纳。 |
| [itsukiken1/bulkcalc](https://github.com/itsukiken1/bulkcalc/tree/d229c07) | README 声明 MIT，无独立许可文件 | index.html 中 fetchRate、parseInput、calculate、结果表与总量计算。按单件和数量分开。 |
| [PartnaCarl/aurum-mcp-servers](https://github.com/PartnaCarl/aurum-mcp-servers/tree/bd233db) | 扩展检索样本，未见仓库级许可 | fba_fee_calculator_server.py 和 test_servers.py 的尺寸档、推荐费及组合费用。测试含另写的费用函数，首版直接测生产函数。 |

以上代码未提供可直接信任的官方费表更新链路。本项目把远程汇率刷新、用户导入费率、扩展升级分开，费率 JSON 不执行脚本。

## 官方依据与限制

- [美国配送费用入口](https://sellercentral.amazon.com/help/hub/reference/external/G201411300)、[2027 配送费表](https://sellercentral.amazon.com/help/hub/reference/external/GABBX6GZPA8MSZGW)、[尺寸分段](https://sellercentral.amazon.com/gp/help/external/GG5KW835AHDJCH8W)、[低价政策](https://sellercentral.amazon.com/gp/help/external/GMUTB89XM7AATPR3)。原生直读部分入口只给 JavaScript 外壳。通过官方公开检索正文与本地 Chrome 渲染表格核对。按该页标准尺寸和大件表录入普通、服装和危险品的三列价档。非旺季 2026-01-15 至 10-14，旺季 2026-10-15 至 2027-01-14，下一段 2027-01-15 至 10-14。2026-04-17 起对基础配送费另估 3.5% 燃油及物流附加，旺季仍收。其未来持续性未保证。
- 小标按实重，其他支持档按实重与英寸体积除 139 取大。大件计算体积重时宽高至少 2 英寸。大件在 2027-01-15 由两档变四档。超出 50 磅或尺寸、围长上限可能落入 Oversize、Overmax 等，2027 超大件费表另有 01-15 至 02-16 和 02-17 起的区分。**未实现该组自动报价**，主动要求手动配送和仓储。特殊处理、SIPP、低库存、退货处理、其他账户费用可按件填在相应费用栏。
- 2027-01-15 起低于 $10 的汽车动力、紧凑家电、乐器影音、媒体与电脑不再享受低价档。媒体等未收录收费类目不可套用通用佣金，请手填并计入适用的额外成交费用。低价资格未知时也需覆盖配送。$10 和 $50 均入中间档。
- [美国标准佣金](https://sell.amazon.com/pricing) 给出最低收费、全价阶梯及累进档。前台分类路径通过独立映射规则匹配常用收费类目，保留手动修正。前台分类不保证等于实际收费类目。只覆盖文件列出的常用分类，不含 Renewed、特殊设备、处方宠物食品、商业折扣和专项优惠。佣金快照从核对日向前、向后沿用到本工具覆盖界限，未验证每个日期的历史或未来特例。
- [月度仓储](https://sellercentral.amazon.com/gp/help/external/G3EDYEF6KUCFQTNM) 与 [统一仓储](https://sellercentral.amazon.com/help/hub/reference/external/GVZX6EAEL2KZ3SGA)。旧制至 2027-01-31。2027-02-01 起取消利用率附加，超龄合入统一仓储，仓储旺季仍按 10 至 12 月。金额按立方英尺。用统一页面的旧制对照表和新制表，日均分摊是本地估计，456 日按 456 起档。危险品按表附加差额估算，特殊豁免和历史超龄账单需另核。自动仓储依赖同日尺寸规则，缺少任一天的尺寸或仓储规则就要求手填。
- [入库配置](https://sellercentral.amazon.com/help/hub/reference/external/GC3Q44PBK8BXQW3Z?locale=en-us) 取决于货件拆分和区域，2027-01-15 起标准尺寸中部区域并入东部。官方英文帮助的检索正文可见标准品表格，直读页面仅返回 JS 外壳。标准件未填时按最少拆分上限估算，小标看实重，大标按实重和亚马逊体积重取大。大标不超过 12 oz 时 $0.20–0.40，采用 $0.40 估值。符合条件且采用亚马逊优化分仓可免收。单件手填（含 0）优先，其次为站点预设。无法从商品页获知实际发货方案。大件分仓未录入。
- 内置 JSON 的 to 包括本地复核边界，特别是燃油、佣金与统一仓储，不能作为官方宣布失效的证明。所有结果均为本地估算，未标为 Amazon API 返回。详见 [验证记录](VALIDATION.md)。


## 美国站服装及低价配送复核 · 2026-12-20 至 21

在工作 Chrome 展开[亚马逊配送费变更表](https://sellercentral.amazon.com/help/hub/reference/external/GABBX6GZPA8MSZGW?locale=en-US)，逐格与 `src/rates/US/2026-27.json` 对照。按普通、服装、危险品三类，三段日期及三档售价，标准件 21 行合计 567 个单元，大件 4 行合计 108 个单元（含旧表重复映射的尺寸档）。对照的 675 个单元未发现费率差异。范围仅限已支持尺寸和日期，不含超限件、仓储及入库。版本文件本次保留原数值。

1. 先按销售日取表，再按配送类别和售价选列。[低价 FBA 规则](https://sellercentral.amazon.com/help/hub/reference/external/GJTAVU7P2W2VE8Q9?locale=en-US)将符合条件的低价商品纳入专列。服装低价只取一次该列，燃油按适用日另计一次。折扣作为手动输入，买家付给卖家的运费参与佣金计算，未计入配送价档。实际促销、优惠券的结算口径仍需用订单核实。
2. [收费类目说明](https://sellercentral.amazon.com/help/hub/reference/external/GFD6HLGAEZC9VBGJ?locale=en-US)将袜类归入服装，区分鞋靴和服装。页面导航只作为匹配依据。鞋靴默认使用普通配送表，实际 ASIN 若按服装计费可单独指定服装表，保留鞋靴佣金。不能由“服装和鞋靴”复选框推断所有鞋靴的仓库收费分类。
3. [计费重](https://sellercentral.amazon.com/gp/help/external/GEVWP48HPBLEFJEY?locale=en-US)采用完整精度。距离重量进位分界不超过 0.01 lb 且未正好落在界线上时提示核实包装。提示本身不影响计费。
4. [卖家精灵计算器](https://www.sellersprite.com/v3/calculator/index)仅作独立交叉验证。在费用弹窗检查 Clothing、旺季并重新计算，避免切换选项时读到旧值。过程和差异见 VALIDATION.md。

## 2026-12-21 德国站页面价格与美国站低价服装

- 通过[德国站家居畅销榜](https://www.amazon.de/gp/bestsellers/kitchen)及商品详情页确认，德国站页面可能显示 USD，不能把显示价格直接当作欧元。保留页面原币种字符串，避免进入美国计算输入。德国站四款采样、价格和限制见 VALIDATION.md。
- 从[美国站服饰榜](https://www.amazon.com/gp/bestsellers/fashion)及站内搜索补充样本。[防滑袜 B0FKN8P33Q](https://www.amazon.com/dp/B0FKN8P33Q)在购买区同时含整包价和单包参考价，优先购买价节点并排除单位价。实价与 $10 边界已在[卖家精灵](https://www.sellersprite.com/v3/calculator/index)核对。

## 2026-12-21 交叉识别商品类目

5 款美国站服饰大类商品的实读结果和链接列在 VALIDATION.md。只提取商品详情列表、Best Sellers Rank 表格行或 SalesRank 节点，忽略 Top 100 导航链接和外部插件摘要。每个子榜与大类分别匹配，多个结果去重，冲突则要求手选。缺失排名不阻断有效导航。前台导航和排名可能共享数据源，两者一致也不代表已通过后台账单验证。无需额外浏览器权限。
