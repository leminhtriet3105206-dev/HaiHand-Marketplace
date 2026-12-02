FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY event_spec.json ./event_spec.json
COPY analytics ./analytics

ENV PYTHONUNBUFFERED=1
ENV TZ=Asia/Ho_Chi_Minh

# C7: job theo ngày dùng --since 2d; job theo cửa sổ (7/30/90 ngày, cohort, heatmap, related, RFM) đọc 90 ngày
CMD ["sh", "-c", "while true; do python -m analytics.run --job daily_metrics,funnel,search_insights --since 2d; python -m analytics.run --job rfm_segments,cohorts,product_performance,heatmap,related_products --since 90d; sleep 3600; done"]
