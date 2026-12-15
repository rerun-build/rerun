-- What people live through on the app, from PostHog's `$web_vitals` (HogQL). The 75th percentile of
-- each vital, by page, by week, by region and by device. Run it in PostHog (SQL insight) or through the
-- admin's `posthog-query.service.ts`; compare the same weekdays 7 days before and after a release.
--
-- The host is a placeholder: replace `{host}` with the app's host before running it.
select
    toStartOfWeek(timestamp, 1) as week,
    properties.$pathname as path,
    multiIf(properties.$geoip_continent_code = 'EU', 'EU', properties.$geoip_continent_code = 'NA', 'NA', properties.$geoip_continent_code = 'AS', 'AS', properties.$geoip_continent_code = 'SA', 'SA', 'other') as region,
    if(properties.$device_type = 'Desktop', 'desktop', 'mobile') as device,
    count() as samples,
    round(quantile(0.75)(toFloat(properties.$web_vitals_LCP_value))) as lcp_p75,
    round(quantile(0.75)(toFloat(properties.$web_vitals_FCP_value))) as fcp_p75,
    round(quantile(0.75)(toFloat(properties.$web_vitals_INP_value))) as inp_p75,
    round(quantile(0.75)(toFloat(properties.$web_vitals_CLS_value)), 3) as cls_p75,
    -- With `web_vitals_attribution` on, the element behind the LCP and the target of the slowest INP.
    topK(3)(properties.$web_vitals_LCP_attribution.element) as lcp_elements,
    topK(3)(properties.$web_vitals_INP_attribution.interactionTarget) as inp_targets
from events
where event = '$web_vitals'
    and properties.$host = '{host}'
    and timestamp > now() - interval 28 day
    and properties.$pathname in ('/', '/auth', '/welcome')
group by week, path, region, device
having samples >= 50
order by week desc, path, region, device
