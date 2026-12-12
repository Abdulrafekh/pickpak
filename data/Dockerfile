# PickPak data pipeline image: Python + pyosmium + numpy + scipy.
FROM python:3.12-slim
RUN pip install --no-cache-dir osmium numpy scipy networkx
WORKDIR /work
ENTRYPOINT ["python", "data/build.py"]
CMD ["data/raw/pakistan-latest.osm.pbf", "--out", "data/out"]
