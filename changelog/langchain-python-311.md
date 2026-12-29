### Security
- **The Python SDK's `langchain` extra no longer installs `orjson`**, which has four security bugs and no fixed release. LangChain itself has moved off it for Python 3.11 and later. On Python 3.10 the extra now leaves LangChain out, so use 3.11 or later for `refract_langchain`. Refract's own code never called `orjson`, and the rest of the SDK still runs on 3.10.
