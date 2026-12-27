from feed.service import feed


class Authors:
    names = {1: "Ada"}

    def by_id(self, author_id):
        return self.names.get(author_id)

    def by_ids(self, author_ids):
        return {author_id: self.names[author_id] for author_id in author_ids if author_id in self.names}


posts = [{"title": "One", "author_id": 1}, {"title": "Two", "author_id": 9}]
assert feed(posts, Authors()) == ["One by Ada", "Two by Deleted user"]
assert feed([], Authors()) == []
