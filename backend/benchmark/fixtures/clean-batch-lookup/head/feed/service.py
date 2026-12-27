from typing import Protocol


class Authors(Protocol):
    def by_id(self, author_id: int) -> str | None: ...

    def by_ids(self, author_ids: set[int]) -> dict[int, str]: ...


def feed(posts: list[dict], authors: Authors) -> list[str]:
    names = authors.by_ids({post["author_id"] for post in posts})
    return [f"{post['title']} by {names.get(post['author_id']) or 'Deleted user'}" for post in posts]
