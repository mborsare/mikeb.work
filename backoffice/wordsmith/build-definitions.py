#!/usr/bin/env python3
"""Build offline word meanings from the licensed Princeton WordNet 3.0 archive.

Usage: python3 build-definitions.py /path/to/WordNet-3.0.tar.gz
The archive is read in place; no downloaded code is executed or extracted.
"""
import hashlib
import json
import re
import string
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = 'https://wordnetcode.princeton.edu/3.0/WordNet-3.0.tar.gz'
PARTS = {'1': 'noun', '2': 'verb', '3': 'adj', '4': 'adv', '5': 'adj'}
RULES = {
    'noun': [('s', ''), ('ses', 's'), ('ves', 'f'), ('xes', 'x'), ('zes', 'z'),
             ('ches', 'ch'), ('shes', 'sh'), ('men', 'man'), ('ies', 'y')],
    'verb': [('s', ''), ('ies', 'y'), ('es', 'e'), ('es', ''), ('ed', 'e'),
             ('ed', ''), ('ing', 'e'), ('ing', '')],
    'adj': [('er', ''), ('est', ''), ('er', 'e'), ('est', 'e')],
    'adv': [],
}
# Original descriptions for common function words, whose ordinary grammatical
# uses are outside WordNet's focus on nouns, verbs, adjectives and adverbs.
FUNCTION_WORDS = {
    'a': 'One; any single member of a class.',
    'an': 'One; a form of a used before a vowel sound.',
    'as': 'To the same degree; in the role or manner of.',
    'at': 'Expressing a place, point in time, or particular condition.',
    'by': 'Near or beside; through the action or means of.',
    'he': 'The male person or animal previously mentioned.',
    'her': 'The female person or animal previously mentioned; belonging to her.',
    'him': 'The male person or animal receiving an action.',
    'his': 'Belonging to the male person or animal previously mentioned.',
    'if': 'On the condition that; whether.',
    'in': 'Inside or within a place, period, or situation.',
    'is': 'Exists or has a particular quality; a form of be.',
    'it': 'A thing, animal, or situation already mentioned or understood.',
    'its': 'Belonging to a thing or animal already mentioned.',
    'me': 'The speaker as the person receiving an action.',
    'my': 'Belonging to the speaker.',
    'of': 'Expressing a relationship, belonging, origin, or part of a whole.',
    'on': 'Supported by or touching a surface; taking place at a stated time.',
    'or': 'Introducing an alternative or another possibility.',
    'our': 'Belonging to the speaker and one or more other people.',
    'she': 'The female person or animal previously mentioned.',
    'so': 'To that extent; in that way; therefore.',
    'than': 'Introducing the second part of a comparison.',
    'the': 'Indicating a particular person, thing, or group.',
    'their': 'Belonging to the people or things previously mentioned.',
    'them': 'The people or things receiving an action.',
    'they': 'The people or things previously mentioned.',
    'this': 'The particular person or thing nearby or currently being discussed.',
    'to': 'Expressing direction, destination, or purpose.',
    'us': 'The speaker and others as the people receiving an action.',
    'we': 'The speaker together with one or more other people.',
    'who': 'Asking or stating which person.',
    'you': 'The person or people being addressed.',
    'your': 'Belonging to the person or people being addressed.',
    'qi': 'A vital force in traditional Chinese philosophy.',
    'aa': 'A rough, broken form of basaltic lava.',
    'za': 'An informal word for pizza.',
    'hm': 'An expression of thought, doubt, or hesitation.',
    'sh': 'An instruction to be quiet.',
    'tsk': 'A clicking sound expressing disapproval.',
}


def build(archive_path):
    enabled = set((ROOT / 'enable1.txt').read_text().split())
    senses, best, by_part, exceptions = {}, {}, {}, {}
    with tarfile.open(archive_path) as archive:
        def read(name):
            return archive.extractfile('WordNet-3.0/' + name).read().decode('ascii')

        license_text = read('LICENSE').strip()
        for part in RULES:
            for line in read('dict/data.' + part).splitlines():
                if not line[:1].isdigit():
                    continue
                offset, _, gloss = line.partition('|')
                meaning = re.split(r';\s*"', gloss.strip())[0].strip()
                if len(meaning) > 210:
                    meaning = meaning[:207].rsplit(' ', 1)[0] + '…'
                senses[(part, offset.split()[0])] = meaning
            exceptions[part] = dict((row[0], row[1:]) for row in
                                    (line.split() for line in read('dict/' + part + '.exc').splitlines()) if row)
            by_part[part] = {}
        for line in read('dict/index.sense').splitlines():
            key, offset, sense_number, tagged = line.split()
            word, sense = key.split('%')
            if not re.fullmatch('[a-z]+', word):
                continue
            part = PARTS[sense[0]]
            rank = (int(tagged), -int(sense_number), -list(RULES).index(part))
            meaning = senses[(part, offset)]
            previous = by_part[part].get(word)
            if not previous or rank > previous[0]:
                by_part[part][word] = (rank, meaning)
            if word in enabled and (word not in best or rank > best[word][0]):
                best[word] = (rank, meaning)
    meanings = {word: entry[1] for word, entry in best.items()}
    for word in sorted(enabled):
        if word in best and best[word][0][0] > 0:
            continue
        candidates = [best[word]] if word in best else []
        for part, rules in RULES.items():
            stems = list(exceptions[part].get(word, []))
            for suffix, replacement in rules:
                if word.endswith(suffix) and len(word) > len(suffix) + 1:
                    stem = word[:-len(suffix)] + replacement
                    stems.append(stem)
                    if part == 'verb' and suffix in ('ed', 'ing') and len(stem) > 2 and stem[-1] == stem[-2]:
                        stems.append(stem[:-1])
            candidates.extend(by_part[part][stem] for stem in stems if stem in by_part[part])
        if candidates:
            meanings[word] = max(candidates, key=lambda entry: entry[0])[1]
    meanings.update({word: meaning for word, meaning in FUNCTION_WORDS.items() if word in enabled})
    target = ROOT / 'definitions'
    target.mkdir(exist_ok=True)
    (target / 'LICENSE.txt').write_text(license_text + '\n', encoding='utf-8')
    digest = hashlib.sha256(Path(archive_path).read_bytes()).hexdigest()
    for letter in string.ascii_lowercase:
        data = {'source': SOURCE, 'sourceSha256': digest, 'license': license_text,
                'definitions': {word: meanings[word] for word in sorted(meanings) if word.startswith(letter)}}
        (target / (letter + '.json')).write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(json.dumps({'definitions': len(meanings), 'validWords': len(enabled),
                      'bytes': sum(file.stat().st_size for file in target.glob('*.json')),
                      'examples': {word: meanings.get(word) for word in ['cat', 'cats', 'sat', 'taxes', 'qi', 'at', 'wordsmith']}}))


if __name__ == '__main__':
    build(sys.argv[1])
