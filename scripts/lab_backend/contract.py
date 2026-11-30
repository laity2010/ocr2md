"""Pure task fingerprint helpers from WP06A."""
import hashlib
import json
def sha(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()
def canonical(value):
    return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'))
