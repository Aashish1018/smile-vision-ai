# The page and the API in one image, for a host that runs one container. Built by deploy/bake.hcl from the two images that
# everything else uses too.
FROM api
COPY --from=web /usr/share/nginx/html /app/site
COPY vercel.json /app/site/vercel.json
ENV SITE_DIR=/app/site
USER app
